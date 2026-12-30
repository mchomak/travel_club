import {afterEach,expect,test,vi} from 'vitest';
import {act,cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {MapTransferPanel} from './map-transfer-panel';
import {mapsClient,type MapRouteResult} from '@/lib/maps-client';
import {buildDayRoute} from '@/lib/day-route';
import {emptyDay,newItem,newTrip} from '@/lib/trip-ui';
import type {TripInput} from '@/lib/contracts';

afterEach(()=>{cleanup();vi.restoreAllMocks();});
const day=emptyDay('2026-10-01');
const place=(name:string,latitude:number)=>({name,address:'',latitude,longitude:20,provider:'manual' as const});
const trip:TripInput={...newTrip(),start_date:day.date,end_date:day.date,days:[day],rates:[],items:[
 {...newItem('activity',day,'RUB',day.date),id:'from',title:'Музей',start_time:'10:00',end_time:'11:00',map_place:place('Музей',1)},
 {...newItem('activity',day,'RUB',day.date),id:'to',title:'Парк',start_time:'15:00',end_time:'16:00',map_place:place('Парк',2)}]};
const leg=buildDayRoute(trip,day.id).legs.find(value=>value.from.itemId==='from'&&value.to.itemId==='to')!;
const result=(minutes:number):MapRouteResult=>({status:'ok',distance_m:1000,duration_s:minutes*60,geometry:{type:'LineString',coordinates:[[1,2],[3,minutes]]},approximate:false,message:null});

test('requests both modes, selects geometry and applies the selected transfer',async()=>{
 const route=vi.spyOn(mapsClient,'route').mockImplementation(async (_from,_to,mode)=>result(mode==='drive'?10:20));
 const geometry=vi.fn(),apply=vi.fn();
 render(<MapTransferPanel trip={trip} leg={leg} routingEnabled onApply={apply} onGeometryChange={geometry}/>);
 await waitFor(()=>expect(route).toHaveBeenCalledTimes(2));
 expect(await screen.findByText(/20 мин/)).toBeInTheDocument();
 fireEvent.click(screen.getByRole('button',{name:/Пешком/}));
 await waitFor(()=>expect(geometry).toHaveBeenLastCalledWith(result(20).geometry));
 fireEvent.click(screen.getByRole('button',{name:'Добавить в маршрут'}));
 expect(apply).toHaveBeenCalledOnce();
 expect(apply.mock.calls[0][0]).toMatchObject({start_time:'14:40',end_time:'15:00',auto_transfer:{mode:'walk'}});
});

test('does not publish a late result after changing pair or unmount',async()=>{
 let resolve!: (value:MapRouteResult)=>void;
 vi.spyOn(mapsClient,'route').mockImplementation(()=>new Promise(r=>{resolve=r;}));
 const geometry=vi.fn();
 const view=render(<MapTransferPanel trip={trip} leg={leg} routingEnabled onApply={()=>{}} onGeometryChange={geometry}/>);
 view.unmount();
 const count=geometry.mock.calls.length;
 await act(async()=>resolve(result(10)));
 expect(geometry).toHaveBeenCalledTimes(count);
});

test('retry is local to the pair and replaces a failed estimate',async()=>{
 const route=vi.spyOn(mapsClient,'route').mockImplementation(async (_from,_to,mode)=>{if(mode==='walk'&&route.mock.calls.filter(call=>call[2]==='walk').length===1)throw new Error('offline');return result(mode==='walk'?20:10);});
 const retry=vi.spyOn(mapsClient,'retry').mockImplementation(()=>{});
 render(<MapTransferPanel trip={trip} leg={leg} routingEnabled onApply={()=>{}} onGeometryChange={()=>{}}/>);
 fireEvent.click(await screen.findByRole('button',{name:'Повторить расчёт'}));
 expect(await screen.findByText(/20 мин/)).toBeInTheDocument();
 expect(retry).toHaveBeenCalledTimes(2);
});

test('a late result from an old pair cannot overwrite the current geometry',async()=>{
 const pending:((value:MapRouteResult)=>void)[]=[];
 vi.spyOn(mapsClient,'route').mockImplementation(()=>new Promise(resolve=>pending.push(resolve)));
 const geometry=vi.fn();
 const view=render(<MapTransferPanel trip={trip} leg={leg} routingEnabled onApply={()=>{}} onGeometryChange={geometry}/>);
 const nextLeg={...leg,to:{...leg.to,place:place('Другое место',3)}};
 view.rerender(<MapTransferPanel trip={trip} leg={nextLeg} routingEnabled onApply={()=>{}} onGeometryChange={geometry}/>);
 await act(async()=>{pending[2](result(20));});
 expect(geometry).toHaveBeenLastCalledWith(result(20).geometry);
 await act(async()=>{pending[0](result(10));});
 expect(geometry).toHaveBeenLastCalledWith(result(20).geometry);
});

test('requires explicit confirmation of an overlapping transfer without changing adjacent events',async()=>{
 vi.spyOn(mapsClient,'route').mockResolvedValue(result(20));
 const blocked={...trip,items:[{...trip.items[0],end_time:'14:50'},trip.items[1]]};
 const blockedLeg=buildDayRoute(blocked,day.id).legs.find(value=>value.from.itemId==='from'&&value.to.itemId==='to')!;
 const apply=vi.fn();
 render(<MapTransferPanel trip={blocked} leg={blockedLeg} routingEnabled onApply={apply} onGeometryChange={()=>{}}/>);
 await screen.findAllByText(/20 мин/);
 fireEvent.click(screen.getByRole('button',{name:'Добавить в маршрут'}));
 expect(apply).not.toHaveBeenCalled();
 expect(screen.getByRole('alert')).toBeInTheDocument();
 expect(screen.queryByRole('button',{name:'Добавить в маршрут'})).not.toBeInTheDocument();
 fireEvent.click(screen.getByRole('button',{name:'Подтверждаю добавление с конфликтом'}));
 expect(apply).toHaveBeenCalledOnce();
 expect(blocked.items[0].end_time).toBe('14:50');
});

test('switching estimates for an existing transfer does not offer to create another',async()=>{
 vi.spyOn(mapsClient,'route').mockResolvedValue(result(10));
 const {planAutoTransfer}=await import('@/lib/auto-transfers');
 const planned=planAutoTransfer(trip,leg,result(10));
 if(!planned.ok)throw Error(planned.message);
 const saved=planned.item;
 const apply=vi.fn();
 render(<MapTransferPanel trip={{...trip,items:[...trip.items,saved]}} leg={{...leg,itemId:saved.id}} routingEnabled onApply={apply} onGeometryChange={()=>{}}/>);
 await screen.findAllByText(/10 мин/);
 fireEvent.click(screen.getByRole('button',{name:/Пешком/}));
 expect(screen.queryByRole('button',{name:'Добавить в маршрут'})).not.toBeInTheDocument();
 expect(apply).not.toHaveBeenCalled();
});

test('retry immediately clears the selected line',async()=>{
 vi.spyOn(mapsClient,'route').mockImplementation(async (_from,_to,mode)=>{if(mode==='walk')throw Error('offline');return result(10);});
 vi.spyOn(mapsClient,'retry').mockImplementation(()=>{});
 const geometry=vi.fn();
 render(<MapTransferPanel trip={trip} leg={leg} routingEnabled onApply={()=>{}} onGeometryChange={geometry}/>);
 const retry=await screen.findByRole('button',{name:'Повторить расчёт'});
 await waitFor(()=>expect(geometry).toHaveBeenLastCalledWith(result(10).geometry));
 fireEvent.click(retry);
 expect(geometry).toHaveBeenLastCalledWith(null);
});

test('a transfer between day boundaries on another day does not claim this pair',async()=>{
 vi.spyOn(mapsClient,'route').mockResolvedValue(result(10));
 const {planAutoTransfer}=await import('@/lib/auto-transfers');
 const first={...emptyDay('2026-10-01'),map_start:place('A',1),map_end:place('B',2)};
 const second={...emptyDay('2026-10-02'),map_start:place('A',1),map_end:place('B',2)};
 const input={...newTrip(),start_date:first.date,end_date:second.date,days:[first,second],items:[],rates:[]};
 const firstLeg=buildDayRoute(input,first.id).legs.find(value=>value.kind==='connection')!;
 const planned=planAutoTransfer(input,{...firstLeg,mode:'walk'},result(10),{arrivalDate:first.date,arrivalTime:'15:00'});
 if(!planned.ok)throw Error(planned.message);
 const secondLeg=buildDayRoute(input,second.id).legs.find(value=>value.kind==='connection')!;
 render(<MapTransferPanel trip={{...input,items:[planned.item]}} leg={secondLeg} routingEnabled onApply={()=>{}} onGeometryChange={()=>{}}/>);
 await screen.findAllByText(/10 мин/);
 expect(screen.getByRole('button',{name:/Машина/})).toHaveAttribute('aria-pressed','true');
 expect(screen.getByRole('button',{name:'Добавить в маршрут'})).toBeInTheDocument();
});
