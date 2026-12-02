import { expect, test } from "vitest";
import { buildDayRoute } from "./day-route";
import { localRouteLegs } from "./local-route";
import { emptyDay, newItem, newTrip } from "./trip-ui";
test("local legs stop at scheduled travel and omit invalid points and self transitions", () => {
 const day=emptyDay("2026-10-01"), p=(name:string,latitude:number)=>({name,address:"",latitude,longitude:10,provider:"manual" as const});
 const item=(title:string,time:string,latitude:number)=>({...newItem("activity",day,"RUB",day.date),title,start_time:time,map_place:p(title,latitude)});
 const flight={...newItem("flight",day,"RUB",day.date),title:"flight",start_time:"10:00",end_time:"12:00",map_place:p("airport",2),map_end_place:p("arrival",4)};
 const trip={...newTrip(),rates:[],days:[day],items:[item("before","09:00",1),flight,item("during","11:00",3),item("after","13:00",5)]};
 expect(localRouteLegs(buildDayRoute(trip,day.id)).map(leg=>[leg.from.place?.name,leg.to.place?.name])).toEqual([["before","airport"],["arrival","after"]]);
});

test("missing, invalid and identical points never become requests", () => {
 const day=emptyDay("2026-10-01"), p={name:"A",address:"",latitude:1,longitude:10,provider:"manual" as const};
 const item=(title:string,position:number,map_place:typeof p|null)=>({...newItem("activity",day,"RUB",day.date),title,position,map_place});
 const trip={...newTrip(),rates:[],days:[day],items:[item("A",0,p),item("same",1,{...p,name:"same"}),item("missing",2,null),item("invalid",3,{...p,latitude:100}),item("B",4,{...p,latitude:2})]};
 expect(localRouteLegs(buildDayRoute(trip,day.id))).toEqual([]);
});

test("an overnight flight breaks connections even with manual day boundaries", () => {
 const first=emptyDay("2026-10-01"),second=emptyDay("2026-10-02"), p=(name:string,latitude:number)=>({name,address:"",latitude,longitude:10,provider:"manual" as const});
 const flight={...newItem("flight",first,"RUB",first.date),start_time:"22:00",end_time:"06:00",end_day_id:second.id,map_place:p("airport",2),map_end_place:p("arrival",4)};
 const conflict1={...newItem("activity",first,"RUB",first.date),start_time:"23:00",map_place:p("late",2.5)};
 const conflict2={...newItem("activity",second,"RUB",second.date),start_time:"05:00",map_place:p("early",3.5)};
 const trip={...newTrip(),rates:[],days:[{...first,map_end:p("manual end",3)},{...second,map_start:p("manual start",3)}],items:[flight,conflict1,conflict2]};
 expect(localRouteLegs(buildDayRoute(trip,first.id))).toEqual([]);
 expect(localRouteLegs(buildDayRoute(trip,second.id))).toEqual([]);
});

