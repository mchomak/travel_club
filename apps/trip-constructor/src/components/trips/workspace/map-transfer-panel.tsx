"use client";
import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import {Car,Footprints} from 'lucide-react';
import type {ItemInput,TripInput} from '@/lib/contracts';
import {formatRouteDistance,formatRouteDuration,type RouteLeg} from '@/lib/day-route';
import {validRoutePlace} from '@/lib/local-route';
import {mapsClient,mapsErrorMessage,routeCacheKey,travelModeLabels,type MapRouteResult} from '@/lib/maps-client';
import {planAutoTransfer} from '@/lib/auto-transfers';
import {TransferAction} from '../day-route-map';
import styles from './map-transfer-panel.module.css';

type Mode='drive'|'walk';
type Result=MapRouteResult|{error:string};
export interface MapTransferPanelProps {
 trip:TripInput; leg:RouteLeg; routingEnabled:boolean;
 onApply:(item:ItemInput)=>void;
 onGeometryChange:(geometry:MapRouteResult['geometry'])=>void;
 onOpenItem?:(id:string)=>void;
}
const modes:Mode[]=['drive','walk'];
export function MapTransferPanel({trip,leg,routingEnabled,onApply,onGeometryChange,onOpenItem}:MapTransferPanelProps){
 const exact=leg.itemId?trip.items.find(item=>item.id===leg.itemId):undefined;
 const duplicate=modes.map(value=>planAutoTransfer(trip,{...leg,mode:value},{status:'unavailable',distance_m:null,duration_s:null})).find(value=>!value.ok&&value.existingItemId);
 const saved=exact??(duplicate&&!duplicate.ok?trip.items.find(item=>item.id===duplicate.existingItemId):undefined);
 const initialMode=saved?.auto_transfer?.mode??leg.mode;
 const [mode,setMode]=useState<Mode>(initialMode==='walk'?'walk':'drive');
 const [attempt,setAttempt]=useState(0);
 const from=leg.from.place,to=leg.to.place;
 const signature=validRoutePlace(from)&&validRoutePlace(to)?modes.map(value=>routeCacheKey(from,to,value)).join('|'):'';
 const [state,setState]=useState<{signature:string;attempt:number;values:Partial<Record<Mode,Result>>}>({signature:'',attempt:0,values:{}});
 const values=state.signature===signature&&state.attempt===attempt&&routingEnabled?state.values:{};
 const geometryCallback=useRef(onGeometryChange);
 useEffect(()=>{geometryCallback.current=onGeometryChange;},[onGeometryChange]);
 useEffect(()=>{
  if(!routingEnabled||!signature||!from||!to)return;
  let active=true;
  modes.forEach(value=>{void mapsClient.route(from,to,value).then(result=>{
   if(active)setState(old=>({signature,attempt,values:{...(old.signature===signature&&old.attempt===attempt?old.values:{}),[value]:result}}));
  },error=>{if(active)setState(old=>({signature,attempt,values:{...(old.signature===signature&&old.attempt===attempt?old.values:{}),[value]:{error:mapsErrorMessage(error)}}}));});});
  return()=>{active=false;};
 // Signature captures the coordinates used by the route client.
 // eslint-disable-next-line react-hooks/exhaustive-deps
 },[signature,routingEnabled,attempt]);
 const selected=values[mode];
 const geometry=selected&&'status'in selected&&selected.status==='ok'?selected.geometry:null;
 useLayoutEffect(()=>{geometryCallback.current(geometry);},[geometry,signature]);
 useEffect(()=>()=>{geometryCallback.current(null);},[]);
 function retry(){if(!from||!to)return;geometryCallback.current(null);modes.forEach(value=>mapsClient.retry(from,to,value));setAttempt(value=>value+1);}
 const failed=modes.some(value=>{const result=values[value];return result&&('error'in result||result.status==='unavailable');});
 return <section className={styles.panel} aria-label="Расчёт трансфера">
  <div className={styles.modes}>{modes.map(value=>{const result=values[value];const Icon=value==='drive'?Car:Footprints;return <button key={value} type="button" aria-pressed={mode===value} className={styles.mode} onClick={()=>setMode(value)}><Icon size={16} aria-hidden="true"/> {travelModeLabels[value]}<span>{result&&'status'in result&&result.status==='ok'?`${formatRouteDuration(result.duration_s)}${result.distance_m!==null?` · ${formatRouteDistance(result.distance_m)}`:''}`:result&&'error'in result?result.error:result&&'status'in result?result.message||'Нет данных':routingEnabled?'Рассчитываем…':'Расчёт недоступен'}</span></button>;})}</div>
  {failed&&<button type="button" className="text-link" onClick={retry}>Повторить расчёт</button>}
  <TransferAction key={`${leg.key}:${mode}`} trip={trip} leg={{...leg,mode,itemId:saved?.id??leg.itemId}} result={selected} routingEnabled={routingEnabled} onApply={onApply} onOpenItem={onOpenItem} compact/>
 </section>;
}
