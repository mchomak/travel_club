import { act, cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, test, vi } from 'vitest';
import { TravelMaps } from './travel-maps';
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

test('requires a saved selection and confirmation before generating', async () => {
 const user = userEvent.setup();
 const fetcher = vi.fn(async (url: string, options: RequestInit = {}) => {
  if (url.includes('/search?')) return Response.json({results:[{name:'Paris',address:'France',confirmation:'proof'}]});
  if (options.method === 'PUT') return Response.json({status:'missing',message:null,candidates:[{source_key:'day:1:city',source_hash:'hash',label:'Paris'}],stops:[{source_key:'day:1:city',source_hash:'hash',label:'Paris',confirmed:true}],generated_at:null,size_bytes:null});
  return Response.json({status:'missing',message:null,candidates:[{source_key:'day:1:city',source_hash:'hash',label:'Paris'}],stops:[],generated_at:null,size_bytes:null});
 });
 vi.stubGlobal('fetch',fetcher);
 render(<TravelMaps id="example" dirty={false} version={1}/>);
 await user.click(screen.getByText('Карты путешествия'));
 await user.click(await screen.findByRole('button',{name:'Добавить Paris'}));
 expect(screen.getByRole('button',{name:'Сгенерировать карту'})).toBeDisabled();
 await user.click(screen.getByRole('button',{name:'Найти Paris'}));
 await user.click(await screen.findByRole('button',{name:/Paris, France/}));
 await user.click(screen.getByRole('button',{name:'Сохранить остановки'}));
 expect(await screen.findByRole('button',{name:'Сгенерировать карту'})).toBeEnabled();
 const put = fetcher.mock.calls.find(([,options]) => options?.method === 'PUT');
 expect(JSON.parse(String(put?.[1]?.body))).toEqual({stops:[{source_key:'day:1:city',source_hash:'hash',confirmation:'proof'}]});
});

test('blocks map mutations while the itinerary has unsaved changes', async () => {
 const user = userEvent.setup();
 const fetcher = vi.fn(async () => Response.json({status:'missing',message:null,candidates:[{source_key:'day:1:city',source_hash:'hash',label:'Paris'}],stops:[],generated_at:null,size_bytes:null}));
 vi.stubGlobal('fetch', fetcher);
 render(<TravelMaps id="dirty" dirty={true} version={1}/>);
 await user.click(screen.getByText('Карты путешествия'));
 expect(await screen.findByRole('button',{name:'Добавить Paris'})).toBeDisabled();
 expect(screen.getByText(/Сначала сохраните изменения поездки/)).toBeVisible();
 expect(fetcher).toHaveBeenCalledTimes(1);
});

test.each<[string, number, RegExp]>([
 ['provider_not_configured', 503, /ключ Geoapify/i],
 ['provider_rate_limited', 503, /лимит запросов/i],
 ['provider_access_denied', 502, /проверьте серверный ключ и ограничения доступа/i],
])('explains the search failure %s without displaying provider details', async (code, status, message) => {
 const user = userEvent.setup();
 const candidate = {source_key:'city',source_hash:'hash',label:'Paris'};
 const fetcher = vi.fn()
  .mockResolvedValueOnce(Response.json({status:'needs_confirmation',message:null,candidates:[candidate],stops:[{...candidate,confirmed:false}],generated_at:null,size_bytes:null}))
  .mockResolvedValueOnce(Response.json({code, message:'Unexpected provider detail'}, {status}));
 vi.stubGlobal('fetch',fetcher);
 render(<TravelMaps id="example" dirty={false} version={1}/>);
 await user.click(screen.getByText('Карты путешествия'));
 await user.click(await screen.findByRole('button',{name:'Найти Paris'}));
 const alert = await screen.findByRole('alert');
 expect(alert).toHaveTextContent(message);
 expect(alert).not.toHaveTextContent('Unexpected provider detail');
});

test('supports repeated stops with shared confirmation and individual ordering and removal', async () => {
 const user = userEvent.setup();
 const candidates = [{source_key:'a',source_hash:'ha',label:'Paris'}, {source_key:'b',source_hash:'hb',label:'Rome'}];
 let savedStops: Array<{source_key: string; source_hash: string; label: string; confirmed: boolean}> = [];
 const fetcher = vi.fn(async (url: string, options: RequestInit = {}) => {
  if (url.includes('/search?')) return Response.json({results:[{name:'Place',address:null,confirmation:'proof'}]});
  if (options.method === 'PUT') {
   const selection = JSON.parse(String(options.body)) as {stops: Array<{source_key: string; source_hash: string; confirmation?: string}>};
   savedStops = selection.stops.map(stop => ({...candidates.find(candidate => candidate.source_key === stop.source_key)!, confirmed: !!stop.confirmation || savedStops.some(saved => saved.source_key === stop.source_key && saved.confirmed)}));
  }
  return Response.json({status:'missing',message:null,candidates,stops:savedStops,generated_at:null,size_bytes:null});
 });
 vi.stubGlobal('fetch',fetcher);
 render(<TravelMaps id="repeat" dirty={false} version={1}/>);
 await user.click(screen.getByText('Карты путешествия'));
 await user.click(await screen.findByRole('button',{name:'Добавить Paris'}));
 await user.click(screen.getByRole('button',{name:'Добавить Rome'}));
 await user.click(screen.getByRole('button',{name:'Добавить Paris'}));
 expect(screen.getAllByRole('button',{name:'Удалить Paris'})).toHaveLength(2);
 await user.click(screen.getAllByRole('button',{name:'Найти Paris'})[1]);
 expect(screen.getAllByLabelText('Название или адрес')).toHaveLength(1);
 await user.click(await screen.findByRole('button',{name:'Place'}));
 expect(screen.getAllByText(/Подтверждено/)).toHaveLength(2);
 await user.click(screen.getByRole('button',{name:'Добавить Paris'}));
 expect(screen.getAllByText(/Подтверждено/)).toHaveLength(3);
 await user.click(screen.getAllByRole('button',{name:'Удалить Paris'})[2]);
 await user.click(screen.getAllByRole('button',{name:'Переместить Paris выше'})[1]);
 await user.click(screen.getAllByRole('button',{name:'Переместить Paris ниже'})[1]);
 await user.click(screen.getByRole('button',{name:'Сохранить остановки'}));
 const firstPut = fetcher.mock.calls.find(([,options]) => options?.method === 'PUT');
 expect(JSON.parse(String(firstPut?.[1]?.body))).toEqual({stops:[{source_key:'a',source_hash:'ha',confirmation:'proof'},{source_key:'b',source_hash:'hb'},{source_key:'a',source_hash:'ha',confirmation:'proof'}]});
 await user.click(screen.getByText('Карты путешествия'));
 await user.click(screen.getByText('Карты путешествия'));
 await vi.waitFor(() => expect(fetcher).toHaveBeenCalledTimes(4));
 const rows = within(screen.getByRole('list')).getAllByRole('listitem');
 expect(rows.map(row => within(row).getByRole('strong').textContent)).toEqual(['Paris','Rome','Paris']);
 expect(screen.getAllByText(/Подтверждено/)).toHaveLength(2);
 await user.click(screen.getAllByRole('button',{name:'Удалить Paris'})[0]);
 expect(screen.getAllByRole('button',{name:'Удалить Paris'})).toHaveLength(1);
 await user.click(screen.getByRole('button',{name:'Сохранить остановки'}));
 const puts = fetcher.mock.calls.filter(([,options]) => options?.method === 'PUT');
 expect(JSON.parse(String(puts[1][1]?.body))).toEqual({stops:[{source_key:'b',source_hash:'hb'},{source_key:'a',source_hash:'ha'}]});
});

test('preserves edits made while a version refresh is pending', async () => {
 const user = userEvent.setup();
 const state = {status:'missing',message:null,candidates:[{source_key:'a',source_hash:'ha',label:'Paris'}],stops:[],generated_at:null,size_bytes:null};
 let resolveRefresh!: (response: Response) => void;
 const fetcher = vi.fn().mockResolvedValueOnce(Response.json(state)).mockImplementationOnce(() => new Promise<Response>(resolve => { resolveRefresh = resolve; }));
 const onDirtyChange = vi.fn();
 vi.stubGlobal('fetch',fetcher);
 const {rerender} = render(<TravelMaps id="race" dirty={false} version={1} onDirtyChange={onDirtyChange}/>);
 await user.click(screen.getByText('Карты путешествия'));
 await screen.findByRole('button',{name:'Добавить Paris'});
 rerender(<TravelMaps id="race" dirty={false} version={2} onDirtyChange={onDirtyChange}/>);
 await user.click(screen.getByRole('button',{name:'Добавить Paris'}));
 await act(async () => { resolveRefresh(Response.json(state)); });
 expect(fetcher).toHaveBeenCalledTimes(2);
 await vi.waitFor(() => expect(screen.getByRole('button',{name:'Удалить Paris'})).toBeVisible());
 expect(screen.getByRole('button',{name:'Сохранить остановки'})).toBeEnabled();
 expect(onDirtyChange).toHaveBeenLastCalledWith(true);
});
