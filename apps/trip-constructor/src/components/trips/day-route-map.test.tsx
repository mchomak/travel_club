import {afterEach,expect,test,vi} from 'vitest';
import {cleanup,fireEvent,render,screen,within,waitFor} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {DayRouteMap,DayRouteBoundaries} from './day-route-map';
import {emptyDay,newTrip,newItem} from '@/lib/trip-ui';
import {mapsClient} from '@/lib/maps-client';
import type {MapPlace,TripInput} from '@/lib/contracts';
import {useState} from 'react';
import {planAutoTransfer} from '@/lib/auto-transfers';
import {buildDayRoute} from '@/lib/day-route';
const configState=vi.hoisted(()=>({config:{maps_key:null as string|null,search_enabled:false,routing_enabled:false}}));
vi.mock('@/lib/use-maps-config',()=>({useMapsConfig:()=>({...configState,error:null,retry:vi.fn()})}));
vi.mock('./map-canvas',()=>({MapCanvas:({nodes,geometries,label}:{nodes:unknown[];geometries:unknown[];label:string})=><div aria-label={label} data-nodes={JSON.stringify(nodes)} data-lines={JSON.stringify(geometries)}/> }));
afterEach(()=>{cleanup();vi.restoreAllMocks();configState.config.routing_enabled=false;configState.config.maps_key=null;});

test('workspace puts the map before the boundary and route controls', () => {
 configState.config.maps_key = 'test-maps-key';
 const day = emptyDay('2028-02-01');
 render(<DayRouteMap trip={{...newTrip(),days:[day],items:[],rates:[]}} dayId={day.id} onChange={()=>{}} mapFirst />);
 const map = screen.getByLabelText('Карта выбранного дня');
 const boundary = screen.getByRole('combobox', {name:'Начало дня'});
 expect(map.compareDocumentPosition(boundary) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

test('offline keeps the route list available without loading the online map',()=>{
 const online=vi.spyOn(navigator,'onLine','get').mockReturnValue(false);
 configState.config.maps_key='test';
 const day=emptyDay('2026-10-01');
 render(<DayRouteMap trip={{...newTrip(),days:[day],items:[],rates:[]}} dayId={day.id} onChange={()=>{}}/>);
 expect(screen.getByText(/Нет соединения: онлайн-карта/)).toBeInTheDocument();
 expect(screen.queryByLabelText('Карта выбранного дня')).not.toBeInTheDocument();
 expect(screen.getByLabelText('Участки маршрута')).toBeInTheDocument();
 online.mockRestore();
});

test('optional unset day boundaries are described without claiming all places are filled',()=>{
 const day=emptyDay('2026-10-01');
 render(<DayRouteMap trip={{...newTrip(),days:[day],items:[],rates:[]}} dayId={day.id} onChange={()=>{}}/>);
 expect(screen.queryByText('Все места заполнены')).not.toBeInTheDocument();
 fireEvent.click(screen.getByText('Проверка мест'));
 expect(screen.getByText(/Начало дня: место не указано/)).toBeVisible();
 expect(screen.getByText(/Конец дня: место не указано/)).toBeVisible();
 expect(screen.queryByText(/замечаний/)).not.toBeInTheDocument();
});

test('reports incomplete connections and scheduled overnight transport',()=>{
 const first=emptyDay('2026-10-01'),second=emptyDay('2026-10-02');
 const flight={...newItem('flight',first,'RUB',first.date),title:'Рейс',start_time:'23:00',end_time:'02:00',end_day_id:second.id};
 render(<DayRouteMap trip={{...newTrip(),start_date:first.date,end_date:second.date,days:[first,second],items:[flight],rates:[]}} dayId={first.id} onChange={()=>{}}/>);
 expect(screen.getByText(/Запланированный переезд · 2026-10-01 23:00 → 2026-10-02 02:00/)).toBeInTheDocument();
 expect(screen.getByText(/Неполный итог/)).toBeInTheDocument();
});

test('a saved transfer shows capacity-based vehicles, without treating quantity as vehicles in fixed mode',()=>{
 const day=emptyDay('2026-10-01'),point:MapPlace={name:'Парк',address:'',latitude:1,longitude:2,provider:'manual'};
 const base:TripInput={...newTrip(),participants:5,start_date:day.date,end_date:day.date,days:[day],rates:[],items:[{...newItem('activity',day,'RUB',day.date),title:'Парк',start_time:'12:00',map_place:point},{...newItem('meal',day,'RUB',day.date),title:'Кафе',start_time:'15:00',map_place:{...point,name:'Кафе',latitude:3}}]};
 const planned=planAutoTransfer(base,buildDayRoute(base,day.id).legs.find(leg=>leg.from.label==='Парк'&&leg.to.label==='Кафе')!,{status:'ok',distance_m:900,duration_s:540});
 if(!planned.ok)throw Error(planned.message);
 const saved={...planned.item,calculation_mode:'capacity' as const,capacity:4,quantity:'3'};
 const view=render(<DayRouteMap trip={{...base,items:[...base.items,saved]}} dayId={day.id} onChange={()=>{}}/>);
 expect(screen.getByText(/Транспорта: 2/)).toBeInTheDocument();
 view.rerender(<DayRouteMap trip={{...base,items:[...base.items,{...saved,participants_override:3}]}} dayId={day.id} onChange={()=>{}}/>);
 expect(screen.getByText(/Транспорта: 1/)).toBeInTheDocument();
 view.rerender(<DayRouteMap trip={{...base,items:[...base.items,{...saved,capacity:0}]}} dayId={day.id} onChange={()=>{}}/>);
 expect(screen.queryByText(/Транспорта:/)).not.toBeInTheDocument();
 view.rerender(<DayRouteMap trip={{...base,items:[...base.items,{...saved,calculation_mode:'fixed'}]}} dayId={day.id} onChange={()=>{}}/>);
 expect(screen.queryByText(/Транспорта:/)).not.toBeInTheDocument();
});

test('a manually entered local transfer remains visible with its saved price and schedule',()=>{
 const day=emptyDay('2026-10-01'),point:MapPlace={name:'Аэропорт',address:'',latitude:1,longitude:2,provider:'manual'};
 const item={...newItem('transfer',day,'RUB',day.date),title:'Такси',subtype:'taxi' as const,start_time:'10:00',end_time:'10:30',unit_price:'500',map_place:point,map_end_place:{...point,name:'Отель',latitude:3}};
 const open=vi.fn();render(<DayRouteMap trip={{...newTrip(),days:[day],items:[item],rates:[]}} dayId={day.id} onChange={()=>{}} onOpenItem={open}/>);
 expect(screen.getByText(/Цена за единицу: 500 RUB/)).toHaveTextContent('10:00–10:30');
 fireEvent.click(screen.getByRole('button',{name:'Открыть трансфер'}));expect(open).toHaveBeenCalledWith(item.id);
 expect(within(screen.getByRole('group',{name:'Такси'})).getAllByRole('link',{name:'Открыть место на карте'})).toHaveLength(2);
});

test('an ambiguous boundary warning focuses its field',async()=>{
 const day=emptyDay('2026-10-01'),point:MapPlace={name:'Отель',address:'',latitude:1,longitude:2,provider:'manual'};
 const hotel=(id:string)=>({...newItem('hotel',day,'RUB',day.date),id,title:id,check_in:'2026-09-30',check_out:'2026-10-02',map_place:point});
 render(<DayRouteMap trip={{...newTrip(),days:[day],items:[hotel('A'),hotel('B')],rates:[]}} dayId={day.id} onChange={()=>{}}/>);
 await userEvent.setup().click(screen.getByText(/Проверка мест ·/));
 await userEvent.setup().click(screen.getAllByRole('button',{name:'Выбрать место'})[0]);
 expect(screen.getByRole('combobox',{name:'Начало дня'})).toHaveFocus();
});

test('a manual transfer appears between its adjacent local connections',()=>{
 const day=emptyDay('2026-10-01'),point=(name:string,latitude:number):MapPlace=>({name,address:'',latitude,longitude:2,provider:'manual'});
 const before={...newItem('activity',day,'RUB',day.date),title:'Встреча',start_time:'09:00',map_place:point('Встреча',1)};
 const taxi={...newItem('transfer',day,'RUB',day.date),title:'Такси',start_time:'10:00',end_time:'10:30',map_place:point('Аэропорт',2),map_end_place:point('Отель',3)};
 const after={...newItem('activity',day,'RUB',day.date),title:'Прогулка',start_time:'11:00',map_place:point('Парк',4)};
 render(<DayRouteMap trip={{...newTrip(),days:[day],items:[before,taxi,after],rates:[]}} dayId={day.id} onChange={()=>{}}/>);
 expect(within(screen.getByLabelText('Участки маршрута')).getAllByRole('group').map(group=>group.getAttribute('aria-label'))).toEqual(['Встреча → Такси','Такси','Такси → Прогулка']);
});

test('scheduled train, bus and water transport are not local transfers',()=>{
 const day=emptyDay('2026-10-01'),point:MapPlace={name:'Место',address:'',latitude:1,longitude:2,provider:'manual'};
 const items=(['train','bus','water'] as const).map((subtype,index)=>({...newItem('transfer',day,'RUB',day.date),title:subtype,subtype,start_time:`0${index+8}:00`,end_time:`0${index+8}:30`,map_place:{...point,latitude:index*2+1},map_end_place:{...point,latitude:index*2+2}}));
 render(<DayRouteMap trip={{...newTrip(),days:[day],items,rates:[]}} dayId={day.id} onChange={()=>{}}/>);
 for(const item of items)expect(screen.queryByRole('group',{name:item.title})).not.toBeInTheDocument();
});

test('an intermediate travel day does not report its transit as a missing place',()=>{
 const days=['2026-10-01','2026-10-02','2026-10-03'].map(emptyDay);
 const flight={...newItem('flight',days[0],'RUB',days[0].date),title:'Рейс',end_day_id:days[2].id,start_time:'20:00',end_time:'06:00'};
 render(<DayRouteMap trip={{...newTrip(),days,items:[flight],rates:[]}} dayId={days[1].id} onChange={()=>{}}/>);
 expect(screen.getByText('Все места заполнены')).toBeInTheDocument();
});

test('a local transfer across midnight keeps the next day destination in the text but off the departure day map',()=>{
 configState.config.maps_key='test';
 const first=emptyDay('2026-10-01'),second=emptyDay('2026-10-02'),point:MapPlace={name:'Аэропорт',address:'',latitude:1,longitude:2,provider:'manual'};
 const taxi={...newItem('transfer',first,'RUB',first.date),title:'Такси',subtype:'taxi' as const,end_day_id:second.id,start_time:'23:50',end_time:'00:20',map_place:point,map_end_place:{...point,name:'Отель',latitude:3}};
 render(<DayRouteMap trip={{...newTrip(),days:[first,second],items:[taxi],rates:[]}} dayId={first.id} onChange={()=>{}}/>);
 const group=screen.getByRole('group',{name:'Такси'});
 expect(group).toHaveTextContent('Маркер 1');expect(group).not.toHaveTextContent('Маркер 2');
 expect(group).toHaveTextContent('Отель · 2 октября');
 expect(within(group).getAllByRole('link',{name:'Открыть место на карте'})).toHaveLength(2);
 expect(group).toHaveTextContent('23:50–00:20');
 const nodes=JSON.parse(screen.getByLabelText('Карта выбранного дня').getAttribute('data-nodes')!);
 expect(nodes.map((node:{place:MapPlace})=>node.place.name)).toEqual(['Аэропорт']);
});

test('an imported Google link can be confirmed as a map point without changing the link',async()=>{
 configState.config={maps_key:'test',search_enabled:true,routing_enabled:false};
 const day=emptyDay('2027-02-01'),url='https://www.google.com/maps/search/?api=1&query=Grand+Palace';
 const item={...newItem('excursion',day,'RUB',day.date),title:'Дворец',map_url:url};
 const point:MapPlace={name:'Grand Palace',address:'Bangkok',latitude:13.75,longitude:100.49,provider:'geoapify'};
 vi.spyOn(mapsClient,'resolveLink').mockResolvedValue({place:null,query:'Grand Palace'});
 vi.spyOn(mapsClient,'search').mockResolvedValue({places:[point]});
 function Harness(){const [trip,setTrip]=useState<TripInput>({...newTrip(),days:[day],items:[item],rates:[]});return <DayRouteMap trip={trip} dayId={day.id} onChange={patch=>setTrip(current=>({...current,...patch}))}/>;}
 const user=userEvent.setup();render(<Harness/>);
 await user.click(screen.getByText(/Проверить места из ссылок/));
 await user.click(screen.getByText('Дворец',{selector:'summary'}));
 expect(screen.getByLabelText('Ссылка Google Maps')).toHaveValue(url);
 await user.click(screen.getByRole('button',{name:'Найти'}));
 await user.click(await screen.findByRole('option',{name:/Grand Palace.*Bangkok/}));
 const nodes=JSON.parse(screen.getByLabelText('Карта выбранного дня').getAttribute('data-nodes')!);
 expect(nodes.some((node:{place:MapPlace|null})=>node.place?.latitude===13.75)).toBe(true);
});

test('separate boundaries and right map share aggregate updates and selection without duplicate provider requests',async()=>{
 configState.config.routing_enabled=true;
 const day=emptyDay('2026-10-01'),p:MapPlace={name:'Hotel',address:'Street',latitude:1,longitude:2,provider:'manual'};
 const hotel={...newItem('hotel',day,'RUB',day.date),id:'stay',title:'Hotel',check_in:'2026-09-30',check_out:'2026-10-02',map_place:p};
 const event={...newItem('activity',day,'RUB',day.date),id:'visit',title:'Visit',map_place:{...p,name:'Visit',latitude:3}};
 const route=vi.spyOn(mapsClient,'route').mockResolvedValue({status:'ok',distance_m:100,duration_s:60,geometry:null,approximate:false,message:''});
 const select=vi.fn();
 function Combined(){const [trip,setTrip]=useState<TripInput>({...newTrip(),days:[day],items:[hotel,event],rates:[]});const change=(patch:Partial<TripInput>)=>setTrip(value=>({...value,...patch}));return <><DayRouteBoundaries trip={trip} dayId={day.id} onChange={change}/><DayRouteMap trip={trip} dayId={day.id} onChange={change} hideBoundaries selectedItemId="visit" onSelectItem={select}/></>;}
 render(<Combined/>);
 expect(screen.getAllByRole('combobox',{name:'Начало дня'})).toHaveLength(1);
 expect(screen.getAllByRole('combobox',{name:'Конец дня'})).toHaveLength(1);
 await waitFor(()=>expect(route).toHaveBeenCalledTimes(4));
 const stop=screen.getAllByRole('button',{name:'Выбрать Visit'})[0];
 fireEvent.click(stop);expect(select).toHaveBeenCalledWith('visit');
 await userEvent.setup().click(screen.getByRole('combobox',{name:'Начало дня'}));
 await userEvent.setup().click(screen.getByRole('option',{name:/^Visit/}));
 expect(screen.getByLabelText('Участки маршрута')).toHaveTextContent('Visit');
 expect(screen.getByRole('combobox',{name:'Начало дня'})).toHaveValue('Visit');
});
test('unconfigured plan exposes controls and saves boundary, mode and untimed order through aggregate change',async()=>{
 vi.spyOn(mapsClient,'config').mockResolvedValue({maps_key:null,search_enabled:false,routing_enabled:false});
 const day=emptyDay('2026-10-01');const p:MapPlace={name:'Парк',address:'',latitude:1,longitude:2,provider:'manual'};
 const trip={...newTrip(),days:[day],rates:[],items:[{...newItem('activity',day,'RUB',day.date),title:'Парк',position:0,map_place:p},{...newItem('meal',day,'RUB',day.date),title:'Кафе',position:1,map_place:{...p,name:'Кафе',latitude:3}}]};
 const change=vi.fn(),route=vi.spyOn(mapsClient,'route'),user=userEvent.setup();
 render(<DayRouteMap trip={trip} dayId={day.id} onChange={change}/>);
 expect(await screen.findByText(/Карта ещё не настроена/)).toBeInTheDocument();
 expect(route).not.toHaveBeenCalled();
 const leg=screen.getByRole('group',{name:'Парк → Кафе'});
 await user.click(within(leg).getByRole('button',{name:/Пешком/}));
 expect(change).toHaveBeenLastCalledWith({days:[expect.objectContaining({map_leg_modes:[{from_key:`item:${trip.items[0].id}:start`,to_key:`item:${trip.items[1].id}:start`,mode:'walk'}]})]});
 await user.click(screen.getByRole('button',{name:'Переместить Кафе вверх'}));
 expect(change.mock.calls.at(-1)?.[0].items.map((i:{position:number})=>i.position)).toEqual([1,0]);
 await user.click(screen.getByRole('combobox',{name:'Начало дня'}));
 await user.click(screen.getByRole('option',{name:/^Парк/}));
 await waitFor(()=>expect(change).toHaveBeenLastCalledWith({days:[expect.objectContaining({map_start:p})]}));
 expect(within(leg).queryByRole('button',{name:/Общественный транспорт/})).not.toBeInTheDocument();
});

test('only local connections are requested and late prior-day routes never appear after day selection',async()=>{
 configState.config={maps_key:'browser-test',routing_enabled:true,search_enabled:false};
 const one=emptyDay('2026-10-01'),two=emptyDay('2026-10-02');
 const p:MapPlace={name:'Отправление',address:'',latitude:1,longitude:2,provider:'manual'},arrival={...p,name:'Прибытие',latitude:5};
 const flight={...newItem('flight',one,'RUB',one.date),title:'Ночной рейс',start_time:'22:00',end_time:'06:00',end_day_id:two.id,map_place:p,map_end_place:arrival};
 const trip={...newTrip(),days:[one,two],rates:[],items:[{...newItem('activity',one,'RUB',one.date),title:'Встреча',start_time:'20:00',map_place:{...p,latitude:2}},flight]};
 let finish!:(result:import('@/lib/maps-client').MapRouteResult)=>void;
 const route=vi.spyOn(mapsClient,'route').mockImplementation(()=>new Promise(resolve=>{finish=resolve;}));
 const view=render(<DayRouteMap trip={trip} dayId={one.id} onChange={()=>{}}/>);
 await waitFor(()=>expect(route).toHaveBeenCalled());
 expect(route.mock.calls.every(([from,to])=>from.latitude!==5&&to.latitude!==5)).toBe(true);
 const markers=JSON.parse(screen.getByLabelText('Карта выбранного дня').getAttribute('data-nodes')!);
 expect(markers.every((node:{place:MapPlace|null})=>node.place?.latitude!==5)).toBe(true);
 view.rerender(<DayRouteMap trip={{...trip,items:[flight]}} dayId={two.id} onChange={()=>{}}/>);
 finish({status:'ok',distance_m:999000,duration_s:900,geometry:{type:'LineString',coordinates:[[2,1],[2,2]]},approximate:false,message:null});
 await waitFor(()=>expect(screen.getByLabelText('Карта выбранного дня')).toHaveAttribute('data-lines','[]'));
 expect(screen.queryByText(/999 км/)).not.toBeInTheDocument();
 expect(screen.getByText('Место прибытия после ночного события')).toBeInTheDocument();
});

test('a measured drive connection creates one real editable taxi and removal permits recreation',async()=>{
 configState.config={maps_key:'browser-test',routing_enabled:true,search_enabled:false};
 const day=emptyDay('2026-10-01'),p:MapPlace={name:'Парк',address:'Улица Парка',latitude:1,longitude:2,provider:'manual'};
 const trip={...newTrip(),start_date:day.date,end_date:day.date,days:[day],rates:[],items:[{...newItem('activity',day,'RUB',day.date),title:'Парк',start_time:'12:00',end_time:'13:00',map_place:p},{...newItem('meal',day,'RUB',day.date),title:'Кафе',start_time:'15:00',end_time:'16:00',map_place:{...p,name:'Кафе',latitude:3}}]};
 const route=vi.spyOn(mapsClient,'route').mockResolvedValue({status:'ok',distance_m:900,duration_s:540,geometry:{type:'LineString',coordinates:[[2,1],[2,3]]},approximate:false,message:null});
 const added=vi.fn(),opened=vi.fn();
 function Harness(){const [draft,setDraft]=useState<TripInput>(trip);return <><DayRouteMap trip={draft} dayId={day.id} onChange={patch=>setDraft({...draft,...patch})} onAddTransfer={item=>{added(item);setDraft({...draft,items:[...draft.items.filter(value=>value.id!==item.id),item]});}} onOpenItem={opened}/><button onClick={()=>setDraft({...draft,items:draft.items.filter(item=>!item.auto_transfer)})}>Удалить автотрансфер</button></>;}
 const user=userEvent.setup();render(<Harness/>);
 const leg=screen.getByRole('group',{name:'Парк → Кафе'});
 await user.click(await within(leg).findByRole('button',{name:'Добавить трансфер в маршрут'}));
 await waitFor(()=>expect(added).toHaveBeenCalledTimes(1));
 expect(added.mock.calls[0][0]).toMatchObject({title:'Такси 1',start_time:'14:51',end_time:'15:00',day_id:day.id,subtype:'taxi',included:false,price_pending:true,auto_transfer:{mode:'drive'}});
 expect(route.mock.calls.every(([, , mode])=>mode!=='transit')).toBe(true);
 await user.click(screen.getByRole('button',{name:'Открыть трансфер'}));
 expect(opened).toHaveBeenCalledWith(added.mock.calls[0][0].id);
 expect(within(screen.getByLabelText('Участки маршрута')).queryByRole('button',{name:'Добавить трансфер в маршрут'})).not.toBeInTheDocument();
 expect(screen.queryByText(/Местные участки:/)).not.toBeInTheDocument();
 await user.click(screen.getByRole('button',{name:'Удалить автотрансфер'}));
 await user.click(await screen.findByRole('button',{name:'Добавить трансфер в маршрут'}));
 await waitFor(()=>expect(added).toHaveBeenCalledTimes(2));
});

test('untimed destination keeps arrive-by inputs available and requires explicit confirmation for schedule conflicts',async()=>{
 configState.config={maps_key:null,routing_enabled:true,search_enabled:false};
 const day=emptyDay('2026-10-01'),p:MapPlace={name:'Парк',address:'',latitude:1,longitude:2,provider:'manual'};
 const trip={...newTrip(),start_date:day.date,end_date:day.date,days:[day],rates:[],items:[{...newItem('activity',day,'RUB',day.date),title:'Парк',start_time:'12:00',end_time:'13:00',map_place:p},{...newItem('meal',day,'RUB',day.date),title:'Кафе',map_place:{...p,name:'Кафе',latitude:3}}]};
 vi.spyOn(mapsClient,'route').mockResolvedValue({status:'ok',distance_m:900,duration_s:540,geometry:null,approximate:false,message:null});
 const added=vi.fn(),user=userEvent.setup();render(<DayRouteMap trip={trip} dayId={day.id} onChange={()=>{}} onAddTransfer={added}/>);
 const leg=screen.getByRole('group',{name:'Парк → Кафе'});
 const time=await within(leg).findByLabelText('Прибыть к — местное время');
 fireEvent.change(time,{target:{value:'15:00'}});
 expect(within(leg).getByLabelText('Прибыть к — местное время')).toHaveValue('15:00');
 fireEvent.change(time,{target:{value:'12:30'}});
 await user.click(within(leg).getByRole('button',{name:'Добавить трансфер в маршрут'}));
 expect(added).not.toHaveBeenCalled();
 expect(within(leg).getByRole('alert')).toHaveTextContent('Парк');
 await user.click(within(leg).getByRole('button',{name:'Подтверждаю добавление с конфликтом'}));
 expect(added).toHaveBeenCalledWith(expect.objectContaining({start_time:'12:21',end_time:'12:30'}));
});

test('an unlocated boundary option attaches the confirmed link place to its source event and day atomically',async()=>{
 const day=emptyDay('2026-10-01'),later=emptyDay('2026-10-02'),p:MapPlace={name:'Парк',address:'Адрес парка',latitude:1,longitude:2,provider:'manual'};
 const target={...newItem('activity',day,'RUB',day.date),title:'Музей',start_time:'15:00'};
 const trip={...newTrip(),days:[day,later],rates:[],items:[{...newItem('activity',later,'RUB',later.date),title:'Другой день',map_place:p},{...newItem('meal',day,'RUB',day.date),title:'Обед',start_time:'12:00',map_place:p},target]};
 const change=vi.fn(),user=userEvent.setup();vi.spyOn(mapsClient,'resolveLink').mockResolvedValue({place:{...p,name:'Музей'},query:null});
 render(<DayRouteMap trip={trip} dayId={day.id} onChange={change}/>);
 await user.click(screen.getByRole('combobox',{name:'Начало дня'}));
 expect(screen.getAllByRole('option').map(option=>option.textContent)).toEqual([expect.stringContaining('Автоматически'),expect.stringContaining('Обед'),expect.stringContaining('Другой день'),expect.stringContaining('Музей'),expect.stringContaining('Указать своё место')]);
 await user.click(screen.getByRole('option',{name:/^Музей/}));
 expect(change).not.toHaveBeenCalled();
 await user.type(screen.getByLabelText('Ссылка Google Maps'),'https://maps.google.com/?q=museum');
 await user.click(screen.getByRole('button',{name:'Найти'}));
 await user.click(await screen.findByRole('option',{name:/^Музей · Адрес парка/}));
 expect(change).toHaveBeenCalledTimes(1);
 expect(change.mock.calls[0][0].days[0].map_start).toMatchObject({name:'Музей',source_url:'https://maps.google.com/?q=museum'});
 expect(change.mock.calls[0][0].items.find((item:{id:string})=>item.id===target.id).map_place).toMatchObject({name:'Музей',latitude:1});
});

test('source refresh rejects a late route response, then explicitly updates the saved snapshot while keeping price and notes',async()=>{
 configState.config={maps_key:null,routing_enabled:true,search_enabled:false};
 const day=emptyDay('2026-10-01'),p:MapPlace={name:'Парк',address:'',latitude:1,longitude:2,provider:'manual'};
 const base:TripInput={...newTrip(),start_date:day.date,end_date:day.date,days:[day],rates:[],items:[{...newItem('activity',day,'RUB',day.date),title:'Парк',start_time:'12:00',end_time:'13:00',map_place:p},{...newItem('meal',day,'RUB',day.date),title:'Кафе',start_time:'15:00',end_time:'16:00',map_place:{...p,name:'Кафе',latitude:3}}]};
 const measured={status:'ok' as const,distance_m:900,duration_s:540,geometry:null,approximate:false,message:null};
 const plan=planAutoTransfer(base,buildDayRoute(base,day.id).legs.find(leg=>leg.from.label==='Парк'&&leg.to.label==='Кафе')!,measured);if(!plan.ok)throw Error(plan.message);
 const saved={...plan.item,unit_price:'500',included:true,price_pending:false,internal_note:'Согласовано'};
 const moved:TripInput={...base,items:[base.items[0],{...base.items[1],start_time:'16:00',end_time:'17:00',map_place:{...p,name:'Кафе',latitude:9}},saved]};
 const route=vi.spyOn(mapsClient,'route').mockResolvedValue(measured),apply=vi.fn(),user=userEvent.setup();
 const view=render(<DayRouteMap trip={moved} dayId={day.id} onChange={()=>{}} onAddTransfer={apply}/>);
 expect(screen.getByText(/Сохранённое время переезда осталось прежним/)).toBeVisible();
 let finish!:(value:typeof measured)=>void;
 route.mockImplementation((from,to)=>from.latitude===1&&to.latitude===9?new Promise(resolve=>{finish=resolve;}):Promise.resolve(measured));
 await user.click(screen.getByRole('button',{name:'Обновить трансфер по исходным событиям'}));
 const newer={...moved,items:moved.items.map(item=>item.id===base.items[1].id?{...item,start_time:'17:00',end_time:'18:00',map_place:{...p,name:'Кафе',latitude:10}}:item)};
 view.rerender(<DayRouteMap trip={newer} dayId={day.id} onChange={()=>{}} onAddTransfer={apply}/>);
 finish(measured);
 expect(await screen.findByRole('alert')).toHaveTextContent(/Повторите расчёт/);
 expect(apply).not.toHaveBeenCalled();
 route.mockResolvedValue(measured);
 await user.click(screen.getByRole('button',{name:'Обновить трансфер по исходным событиям'}));
 await waitFor(()=>expect(apply).toHaveBeenCalledTimes(1));
 expect(apply.mock.calls[0][0]).toMatchObject({id:saved.id,start_time:'16:51',end_time:'17:00',unit_price:'500',included:true,price_pending:false,internal_note:'Согласовано',map_end_place:{latitude:10}});
 view.rerender(<DayRouteMap trip={{...newer,items:newer.items.filter(item=>item.id!==base.items[0].id)}} dayId={day.id} onChange={()=>{}}/>);
 expect(screen.getByText(/Исходное место удалено или не указано/)).toBeVisible();
});

test('compatibility onChange refresh preserves unrelated item edits made while routing is pending',async()=>{
 configState.config={maps_key:null,routing_enabled:true,search_enabled:false};
 const day=emptyDay('2026-10-01'),point:MapPlace={name:'Парк',address:'',latitude:1,longitude:2,provider:'manual'};
 const base:TripInput={...newTrip(),start_date:day.date,end_date:day.date,days:[day],rates:[],items:[{...newItem('activity',day,'RUB',day.date),title:'Парк',start_time:'12:00',end_time:'13:00',map_place:point},{...newItem('meal',day,'RUB',day.date),title:'Кафе',start_time:'15:00',end_time:'16:00',map_place:{...point,name:'Кафе',latitude:3}},{...newItem('insurance',null,'RUB',day.date),title:'Страховка',internal_note:'Прежняя заметка'}]};
 const measured={status:'ok' as const,distance_m:900,duration_s:540,geometry:null,approximate:false,message:null};
 const planned=planAutoTransfer(base,buildDayRoute(base,day.id).legs.find(leg=>leg.from.label==='Парк'&&leg.to.label==='Кафе')!,measured);if(!planned.ok)throw Error(planned.message);
 const trip:TripInput={...base,items:[...base.items.map(item=>item.id===base.items[1].id?{...item,start_time:'16:00',end_time:'17:00'}:item),planned.item]};
 const changed=vi.fn(),route=vi.spyOn(mapsClient,'route').mockResolvedValue(measured),user=userEvent.setup();
 function Harness(){const [draft,setDraft]=useState(trip);return <><DayRouteMap trip={draft} dayId={day.id} onChange={patch=>{changed(patch);setDraft(current=>({...current,...patch}));}}/><button onClick={()=>setDraft(current=>({...current,items:current.items.map(item=>item.type==='insurance'?{...item,internal_note:'Новая заметка'}:item)}))}>Изменить страховку</button><output aria-label="Заметка страховки">{draft.items.find(item=>item.type==='insurance')?.internal_note}</output></>;}
 render(<Harness/>);
 await waitFor(()=>expect(route).toHaveBeenCalled());
 let finish!:(value:typeof measured)=>void;
 route.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));
 await user.click(screen.getByRole('button',{name:'Обновить трансфер по исходным событиям'}));
 await user.click(screen.getByRole('button',{name:'Изменить страховку'}));
 expect(screen.getByLabelText('Заметка страховки')).toHaveTextContent('Новая заметка');
 finish(measured);
 await waitFor(()=>expect(changed).toHaveBeenCalledTimes(1));
 expect(changed.mock.calls[0][0].items.find((item:{type:string})=>item.type==='insurance')).toMatchObject({internal_note:'Новая заметка'});
 expect(changed.mock.calls[0][0].items.find((item:{id:string})=>item.id===planned.item.id)).toMatchObject({start_time:'15:51',end_time:'16:00'});
 expect(screen.getByLabelText('Заметка страховки')).toHaveTextContent('Новая заметка');
});
