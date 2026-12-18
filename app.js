"use strict";
const $=id=>document.getElementById(id), canvas=$('map'),ctx=canvas.getContext('2d',{alpha:false});
const scopeSelect=$('go-scope'),unitSelect=$('go-unit'),metricSelect=$('go-metric'),timeSelect=$('go-time'),scaleSelect=$('go-scale'),ranking=$('go-ranking'),legend=$('go-legend'),summary=$('go-summary'),popup=$('popup');
const rad=Math.PI/180, CELL=.025;
let roads=[],rail=[],water=[],places=[],cityPlaces=[],activePlaces=[],scope=[],activeScope=[],allScopeUnion=null,cityScope=null,scopeUnion=null,wards=[],wardLabels=[],areas=[],groups=[],allGroups=[],cityGroups=[],wardGroups=[],wardMode=false,osakaOnly=false,densityMode=false,index={},world=null,width=1,height=1,dpr=1,centerX=0,centerY=0,scale=1,minScale=1,ready=false,queued=false,selected=null;
const clamp=(n,lo,hi)=>Math.max(lo,Math.min(hi,n));
function merc(lon,lat){return [lon,Math.log(Math.tan(Math.PI/4+clamp(lat,-85,85)*rad/2))/rad]}
function screen(p){return [(p[0]-centerX)*scale+width/2,(centerY-p[1])*scale+height/2]}
function unproject(x,y){return [centerX+(x-width/2)/scale,centerY-(y-height/2)/scale]}
function eventPoint(e){const r=canvas.getBoundingClientRect();return [(e.clientX-r.left)*width/r.width,(e.clientY-r.top)*height/r.height]}
function preprocess(obj){return obj.features.map(f=>{
 const g=f.geometry; if(!g)return null;
 let polygons=g.type==='Polygon'?[g.coordinates]:g.type==='MultiPolygon'?g.coordinates:null;
 let raw=polygons?polygons.flat(1):g.type==='MultiLineString'?g.coordinates:g.type==='LineString'?[g.coordinates]:null;
 if(!raw)return null;
 const b=[Infinity,Infinity,-Infinity,-Infinity];
 const coords=raw.map(r=>r.map(p=>{const q=merc(p[0],p[1]);b[0]=Math.min(b[0],q[0]);b[1]=Math.min(b[1],q[1]);b[2]=Math.max(b[2],q[0]);b[3]=Math.max(b[3],q[1]);return q}));
 let polygonsProjected=null;
 if(polygons){let i=0;polygonsProjected=polygons.map(p=>p.map(()=>coords[i++]));}
 return {props:f.properties||{},coords,polygons:polygonsProjected,bounds:b,value:0,color:'#e5eaee'};
 }).filter(a=>a&&Number.isFinite(a.bounds[0]))}
function boundsOf(items){const b=[Infinity,Infinity,-Infinity,-Infinity];for(const a of items){const x=a.bounds;b[0]=Math.min(b[0],x[0]);b[1]=Math.min(b[1],x[1]);b[2]=Math.max(b[2],x[2]);b[3]=Math.max(b[3],x[3])}return b}
function grid(items){const cells=new Map(),large=[];for(const a of items){
 const b=a.bounds,x0=Math.floor(b[0]/CELL),x1=Math.floor(b[2]/CELL),y0=Math.floor(b[1]/CELL),y1=Math.floor(b[3]/CELL);
 if((x1-x0+1)*(y1-y0+1)>150){large.push(a);continue}
 for(let x=x0;x<=x1;x++)for(let y=y0;y<=y1;y++){const k=x+':'+y;if(!cells.has(k))cells.set(k,[]);cells.get(k).push(a)}
 }return {cells,large}}
function overlap(b,r){return b[2]>=r[0]&&b[0]<=r[2]&&b[3]>=r[1]&&b[1]<=r[3]}
function query(g,r){const found=new Set(g.large);for(let x=Math.floor(r[0]/CELL);x<=Math.floor(r[2]/CELL);x++)for(let y=Math.floor(r[1]/CELL);y<=Math.floor(r[3]/CELL);y++){for(const a of g.cells.get(x+':'+y)||[])found.add(a)}return [...found].filter(a=>overlap(a.bounds,r))}
function viewBounds(){const a=unproject(-5,height+5),b=unproject(width+5,-5);return [...a,...b]}
function constrain(){if(!world)return;scale=clamp(scale,minScale,Math.max(minScale,220000));
 const hx=width/(2*scale),hy=height/(2*scale);
 centerX=world[2]-world[0]<=2*hx?(world[0]+world[2])/2:clamp(centerX,world[0]+hx,world[2]-hx);
 centerY=world[3]-world[1]<=2*hy?(world[1]+world[3])/2:clamp(centerY,world[1]+hy,world[3]-hy);
 $('zout').disabled=scale<=minScale+.001;$('zin').disabled=scale>=220000;
}
function calcMin(){minScale=Math.min(width/(world[2]-world[0]),height/(world[3]-world[1]))}
function closePopup(){selected=null;popup.hidden=true}
function fitWorld(){if(!ready)return;calcMin();scale=minScale;centerX=(world[0]+world[2])/2;centerY=(world[1]+world[3])/2;constrain();closePopup();queue()}
function resize(){
 const oldMin=minScale,rect=canvas.getBoundingClientRect();width=Math.max(1,rect.width);height=Math.max(1,rect.height);
 dpr=Math.min(devicePixelRatio||1,3);canvas.width=Math.round(width*dpr);canvas.height=Math.round(height*dpr);
 ctx.setTransform(canvas.width/width,0,0,canvas.height/height,0,0);
 if(ready){calcMin();scale=Math.max(minScale,scale*minScale/oldMin);constrain();closePopup();queue()}
}
function path(a){for(const ring of a.coords){let first=true;for(const p of ring){const [x,y]=screen(p);if(first){ctx.moveTo(x,y);first=false}else ctx.lineTo(x,y)}if(a.polygons)ctx.closePath()}}
function strokeBatch(items,color,w,dash=[]){if(!items.length)return;ctx.beginPath();for(const a of items)path(a);ctx.strokeStyle=color;ctx.lineWidth=w;ctx.setLineDash(dash);ctx.stroke();ctx.setLineDash([])}
function drawRoads(visible){const major=[],mid=[],minor=[],express=[];
 for(const a of visible){const h=a.props.highway?.replace('_link','')||'';if(h==='motorway'||h==='trunk')express.push(a);else if(h==='primary')major.push(a);else if(h==='secondary')mid.push(a);else if(scale>=4700)minor.push(a)}
 if(scale>=6500)strokeBatch(minor,'#fffdf0',1.8);
 strokeBatch(minor,'#a6a49a',.65);
 if(scale>=2800)strokeBatch(mid,'#fffdf4',2.0);
 strokeBatch(mid,'#98958a',scale>=2800?1:.55);
 strokeBatch(major,'#fff9e6',scale>=2700?2.6:1.65);
 strokeBatch(major,'#b78b50',scale>=2700?1.15:.85);
 strokeBatch(express,'#fcf7dc',scale>=2700?3.4:2.1);
 strokeBatch(express,'#bc8943',scale>=2700?1.8:1.15);
}
function drawRail(visible){const a=visible.filter(v=>v.props.railway!=='subway'),sub=visible.filter(v=>v.props.railway==='subway');
 strokeBatch(a,'#fff',scale>=3000?2.9:2.15);
 strokeBatch(a,'#49576e',scale>=3000?1.35:1.05,[5,3]);
 if(scale>=4000){strokeBatch(sub,'#fff',1.8);strokeBatch(sub,'#67558e',1,[2,3]);}
}
function drawWater(visible){
 const river=[],canal=[],stream=[];
 // Sea is drawn before inland waterways, all inside the selected administrative mask.
 for(const a of visible)if(a.props.kind==='sea'&&a.polygons){ctx.beginPath();path(a);ctx.fillStyle='#255c94';ctx.fill('evenodd');ctx.strokeStyle='#1b4e80';ctx.lineWidth=.75;ctx.stroke()}
 for(const a of visible){
  if(a.props.kind==='sea')continue;
  if(a.polygons){ctx.beginPath();path(a);ctx.fillStyle='#2f70aa';ctx.fill('evenodd');ctx.strokeStyle='#225b92';ctx.lineWidth=.65;ctx.stroke()}
  else if(a.props.kind==='river')river.push(a);else if(a.props.kind==='canal')canal.push(a);else if(scale>=5300)stream.push(a)
 }
 strokeBatch(river,'#28659e',scale>7000?2.1:1.5);
 strokeBatch(canal,'#377bb3',scale>7000?1.6:1.05);
 strokeBatch(stream,'#4a87bb',.9);
}
function drawLabels(showPlaces=true){const occupied=[];
 function label(p){
  const [x,y]=screen(p.p),major=p.kind==='major',city=p.kind==='city',station=p.kind==='station',ward=p.kind==='ward';
  if(x<10||x>width-10||y<10||y>height-12||station&&scale<8000||city&&scale>20000)return;
  const size=ward?(width<=650&&scale<4500?10.5:13):major?13:city?12:11;ctx.font=(major||city||ward?'bold ':'')+size+'px "Hiragino Sans", "Yu Gothic", Meiryo, "Noto Sans CJK JP", sans-serif';ctx.textAlign='center';ctx.textBaseline='bottom';
  const tw=ctx.measureText(p.name).width,dx=0,dy=ward?0:station?7:major?8:3;
  const r=[x-tw/2-3,y-dy-size-3,x+tw/2+3,y+4];
  if(r[0]<0||r[2]>width||occupied.some(b=>overlap(b,r)))return;
  occupied.push(r);
  if(major||station){ctx.beginPath();ctx.arc(x,y,major?3:2.1,0,Math.PI*2);ctx.fillStyle=major?'#263f59':'#425776';ctx.fill();ctx.strokeStyle='#fff';ctx.lineWidth=1;ctx.stroke()}
  ctx.lineJoin='round';ctx.strokeStyle='rgba(255,255,255,.96)';ctx.lineWidth=ward&&width<=650&&scale<4500?2.6:3.3;ctx.strokeText(p.name,x+dx,y-dy);ctx.fillStyle=ward?'#26333e':major?'#19314d':city?'#45535d':'#354866';ctx.fillText(p.name,x+dx,y-dy)
 }
 // Ward labels are prioritized over POIs when the aggregation unit is a ward.
 if(wardMode)wardLabels.forEach(label);
 if(!showPlaces)return;
 if(scale<2000){activePlaces.filter(p=>p.kind==='city'&&!wardMode).forEach(label);activePlaces.filter(p=>p.kind==='major').forEach(label)}
 else{activePlaces.filter(p=>p.kind==='major').forEach(label);activePlaces.filter(p=>p.kind==='city'&&!wardMode).forEach(label);activePlaces.filter(p=>p.kind==='station').forEach(label)}
}
function render(){queued=false;ctx.clearRect(0,0,width,height);ctx.fillStyle='#e9edf0';ctx.fillRect(0,0,width,height);if(!ready)return;
 ctx.lineJoin='round';ctx.lineCap='round';const r=viewBounds(),visibleAreas=query(index.areas,r);
 // The selected business area is displayed using its dissolved administrative boundary.
 ctx.save();ctx.beginPath();path(scopeUnion);ctx.clip('evenodd');ctx.fillStyle='#f7f6f1';ctx.fillRect(0,0,width,height);
 // Heatmap beneath rivers, roads and rail so reference layers remain readable.
 for(const a of visibleAreas){ctx.beginPath();path(a);ctx.fillStyle=a.value>0?a.color:'#e7ebed';ctx.globalAlpha=a.value>0?.84:.65;ctx.fill('evenodd');ctx.globalAlpha=1;ctx.strokeStyle='#89939a';ctx.lineWidth=scale>=5000?.65:.35;ctx.stroke()}
 if($('layer-water').checked)drawWater(query(index.water,r));
 if($('layer-roads').checked)drawRoads(query(index.roads,r));
 if($('layer-rail').checked)drawRail(query(index.rail,r));
 ctx.restore();
 // Draw the selected municipal boundaries, plus ward division lines when grouped by ward.
 strokeBatch(activeScope,'#8796a5',scale>=3000?1.05:.7);
 if(wardMode)strokeBatch(wards,'#536675',1.4);
 if(wardMode||$('layer-places').checked)drawLabels($('layer-places').checked);
 if(selected){for(const a of selected.layers){if(!overlap(a.bounds,r))continue;ctx.beginPath();path(a);ctx.strokeStyle='#fff';ctx.lineWidth=3.6;ctx.stroke();ctx.strokeStyle='#172e41';ctx.lineWidth=1.8;ctx.stroke()}}
}
function queue(){if(!queued){queued=true;requestAnimationFrame(render)}}
function duration(){return timeSelect.value==='all'?24:timeSelect.value[0]==='b'?4:1}
function count(a){const v=timeSelect.value;if(v==='all')return a.total;const start=Number(v.slice(1));return v[0]==='h'?Number(a.hours[start]||0):a.hours.slice(start,start+4).reduce((s,x)=>s+Number(x||0),0)}
function density(a,n=count(a)){return a.area_m2>0?n*100/a.area_m2:0}
function metric(a,n=count(a)){return densityMode?density(a,n):n}
const fmtDensity=v=>Number(v).toLocaleString('ja-JP',{maximumSignificantDigits:5});
const fmtDensityShort=v=>Number(v).toLocaleString('ja-JP',{maximumSignificantDigits:4});
// Count mode is preserved; normalized density has separate fixed thresholds in its own units.
const COLORS=['#a50f15','#d52b25','#ef5128','#f98732','#ffb72d','#f2d849','#a4cd63','#56b6a4','#65a7d5','#bcd6e8'];
const FIXED=[160,80,40,20,10,5,2,1,.5,0];
const DENSITY_FIXED=[.25,.15,.10,.06,.03,.015,.007,.003,.001,0];
const RANK_LIMITS=[1,2,3,5,10,15,20,30,50,75,100,150,200,400,800,1000,1500,Infinity];
const RANK_COLORS=['#710007','#a0000c','#c4151b','#e32d26','#f45c27','#fa9525','#facd42','#e0df48','#b8d64e','#87ca4d','#57b75e','#33a879','#1c9e97','#2d9fb4','#438bc2','#71a3d1','#9ebfdd','#c3d9eb'];
// Ward mode has only 24 members: use the full red-to-light-blue range at nine levels.
const WARD_LIMITS=[1,2,3,5,8,12,16,20,Infinity];
const WARD_COLORS=[RANK_COLORS[0],RANK_COLORS[1],RANK_COLORS[3],RANK_COLORS[5],RANK_COLORS[6],RANK_COLORS[8],RANK_COLORS[11],RANK_COLORS[14],RANK_COLORS[17]];
function makeBins(sorted,fixed,ward=wardMode){
 if(fixed){const limits=densityMode?DENSITY_FIXED:FIXED;return limits.map((min,i)=>({min,color:COLORS[i],label:i===limits.length-1?'0超～'+limits[i-1]+'未満':i===0?min+'以上':min+'～'+limits[i-1]+'未満'}))}
 if(!sorted.length)return [];
 const bins=[];let covered=0,previous=Infinity;
 const limits=ward?WARD_LIMITS:RANK_LIMITS,palette=ward?WARD_COLORS:RANK_COLORS;
 limits.forEach((limit,i)=>{
  let end=Math.min(limit,sorted.length);
  if(end<=covered)return;
  const min=sorted[end-1].value;
  if(min>=previous)return;
  // Never split equal counts into different colours. Extend the effective rank boundary for ties.
  while(end<sorted.length&&sorted[end].value===min)end++;
  const from=covered+1,rank=from===end?from.toLocaleString()+'位':from.toLocaleString()+'～'+end.toLocaleString()+'位';
  const label=densityMode?(previous===Infinity?fmtDensity(min)+'以上':fmtDensity(min)+'～'+fmtDensity(previous)+'未満'):(previous===Infinity?min.toLocaleString()+'件以上':min===previous-1?min.toLocaleString()+'件':min.toLocaleString()+'～'+(previous-1).toLocaleString()+'件');
  bins.push({min,color:palette[i],label,rank,from,end});previous=min;covered=end;
 });
 return bins
}
function colorFor(value,bins,fixed){if(value<=0)return '#e7ebed';const v=fixed?value/duration():value;return bins.find(b=>v>=b.min)?.color||(fixed?COLORS.at(-1):RANK_COLORS.at(-1))}
function makeLegend(bins,fixed){
 legend.replaceChildren();
 const head=document.createElement('div');head.className='legend-title';head.textContent=densityMode?(fixed?'100㎡・1時間当たり（集計期間累計）':'順位・密度（件/100㎡、集計期間累計）'):(fixed?'選択時間帯の1時間当たり（集計期間累計）':'取得実績の順位・件数（同件数は同色）');legend.append(head);
 const list=document.createElement('div');list.className='legend-grid'+(fixed?'':' rank-legend');
 for(const b of bins){
  const row=document.createElement('div');row.className='legend-item';const sw=document.createElement('span');sw.className='swatch';sw.style.background=b.color;
  const t=document.createElement('span');t.className='legend-text';
  if(b.rank){const r=document.createElement('strong');r.className='legend-rank';r.textContent=b.rank;const n=document.createElement('span');n.className='legend-count';n.textContent=b.label;t.append(r,n)}else t.textContent=b.label;
  row.append(sw,t);list.append(row)
 }
 const zero=document.createElement('div');zero.className='legend-item';const sw=document.createElement('span');sw.className='swatch';sw.style.background='#e7ebed';const t=document.createElement('span');t.textContent='実績なし';zero.append(sw,t);list.append(zero);legend.append(list)
}
function applyView(fit){
 if(!ready)return;
 osakaOnly=scopeSelect.value==='osaka';wardMode=osakaOnly&&unitSelect.value==='ward';
 $('unit-control').hidden=!osakaOnly;unitSelect.disabled=!osakaOnly;
 $('metric-control').hidden=false;metricSelect.disabled=false;
 groups=wardMode?wardGroups:osakaOnly?cityGroups:allGroups;
 index.areas=wardMode?index.wardAreas:osakaOnly?index.cityTownAreas:index.allAreas;
 scopeUnion=osakaOnly?cityScope:allScopeUnion;
 activeScope=osakaOnly?[cityScope]:scope;activePlaces=osakaOnly?cityPlaces:places;
 const b=scopeUnion.bounds,mx=(b[2]-b[0])*.045,my=(b[3]-b[1])*.045;world=[b[0]-mx,b[1]-my,b[2]+mx,b[3]+my];
 $('scope-note').textContent=osakaOnly?'対象：大阪市24区。大阪市の地図反映実績371,415件／1,879町丁目。70町名は所在地の暫定推定。':'対象：大阪市域交通圏8市。地図反映実績446,884件／3,999町丁目。180町名は所在地の暫定推定。';
 if(fit)fitWorld();else constrain();update();
}
function update(){if(!ready)return;
 densityMode=metricSelect.value==='density';
 $('unit-note').textContent=wardMode?(densityMode?'区全体の面積当たりで比較します。固定評価は町丁目と同じ密度基準です。':'区内の町丁目を合算。固定評価は町丁目と同じ件数基準のため、順位・件数差を推奨します。'):'';
 $('unit-note').hidden=!wardMode;
 $('density-note').textContent='取得件数 ÷ '+(wardMode?'区全体':'町丁目')+'の境界面積（㎡）× 100。水域を含む面積で、集計期間の累計です。';
 $('rank-heading').textContent=(densityMode?'100㎡当たり取得実績':'取得実績')+' 上位10'+(wardMode?'区':'町丁目');
 $('relative-option').textContent='順位・'+(densityMode?'密度':'件数')+'差（最大'+(wardMode?'9':'18')+'段階・推奨）';
 $('fixed-option').textContent=densityMode?'100㎡・1時間当たり（固定10段階）':'1時間当たりの固定評価（10段階）';
 $('density-note').hidden=!densityMode;
 const rows=groups.map(a=>{const n=count(a);return {a,count:n,value:metric(a,n)}});
 const sorted=rows.filter(x=>x.value>0).sort((x,y)=>y.value-x.value||x.a.city.localeCompare(y.a.city,'ja')||x.a.town.localeCompare(y.a.town,'ja'));
 const fixed=scaleSelect.value==='fixed',bins=makeBins(sorted,fixed);let total=0;
 for(const x of rows){total+=x.count;for(const layer of x.a.layers){layer.value=x.value;layer.color=colorFor(x.value,bins,fixed)}}
 ranking.replaceChildren();sorted.slice(0,10).forEach((x,i)=>{
  const b=document.createElement('button');b.className='rank';const sw=document.createElement('span');sw.className='swatch';sw.style.background=colorFor(x.value,bins,fixed);
  const n=document.createElement('span');n.className='name';n.textContent=(i+1)+'位 '+x.a.city.replace(/^大阪市/,'')+(x.a.town?' '+x.a.town:'');
  const amt=document.createElement('b');
  if(densityMode){amt.className='rank-density';const v=document.createElement('span');v.textContent=fmtDensityShort(x.value)+'件/100㎡';const c=document.createElement('small');c.textContent='実績 '+x.count.toLocaleString()+'件';amt.append(v,c)}
  else amt.textContent=x.count.toLocaleString()+'件';
  b.append(sw,n,amt);b.onclick=()=>zoomTo(x.a);ranking.append(b)
 });
 if(!sorted.length)ranking.textContent='この時間帯の取得実績はありません';
 makeLegend(bins,fixed);summary.textContent='地図表示分：'+total.toLocaleString()+'件 ／ 実績あり：'+sorted.length.toLocaleString()+(wardMode?'区':'町丁目');closePopup();queue()
}
function showPopup(a,x,y){selected=a;popup.replaceChildren();const t=document.createElement('strong');t.textContent=a.city+(a.town?' '+a.town:'');const d=document.createElement('div');d.textContent='選択時間帯：'+count(a).toLocaleString()+'件';const e=document.createElement('div');e.textContent='24時間合計：'+a.total.toLocaleString()+'件';popup.append(t,d,e);
 if(a.area_m2>0){const area=document.createElement('div');area.textContent=(a.isWard?'区面積：':'町丁目面積：')+Math.round(a.area_m2).toLocaleString()+'㎡';const den=document.createElement('div');den.textContent='選択時間帯の密度：'+fmtDensityShort(density(a))+'件/100㎡';popup.append(area,den)}
 if(a.isWard){const p=document.createElement('div');p.textContent='区内の'+a.townCount.toLocaleString()+'町丁目の合計';popup.append(p);if(a.provisionalCount){const note=document.createElement('div');note.textContent='※所在地暫定推定の'+a.provisionalCount+'町名を含む';popup.append(note)}}
 else if(a.provisional){const p=document.createElement('div');p.textContent='※所在地は候補から暫定推定';popup.append(p)}
 popup.hidden=false;const r=canvas.getBoundingClientRect(),w=popup.offsetWidth,h=popup.offsetHeight;
 popup.style.left=r.left+clamp(x+12,6,Math.max(6,width-w-6))+'px';
 popup.style.top=r.top+clamp(y-h-16,6,Math.max(6,height-h-6))+'px';queue()
}
function zoomTo(a){const b=boundsOf(a.layers);centerX=(b[0]+b[2])/2;centerY=(b[1]+b[3])/2;scale=Math.min(width/Math.max(.0001,b[2]-b[0]),height/Math.max(.0001,b[3]-b[1]))/2.1;
 if(width<=650)setPanel(true);constrain();const p=screen([(b[0]+b[2])/2,(b[1]+b[3])/2]);showPopup(a,...p);queue()}
function zoomAt(f,x,y){if(!ready)return;const [wx,wy]=unproject(x,y);scale=clamp(scale*f,minScale,Math.max(minScale,220000));centerX=wx-(x-width/2)/scale;centerY=wy+(y-height/2)/scale;constrain();closePopup();queue()}
function setPanel(collapsed){$('panel').classList.toggle('collapsed',collapsed);$('toggle').textContent=collapsed?'＋':'－';$('toggle').setAttribute('aria-expanded',String(!collapsed))}
$('toggle').onclick=()=>setPanel(!$('panel').classList.contains('collapsed'));
$('zin').onclick=()=>zoomAt(1.65,width/2,height/2);$('zout').onclick=()=>zoomAt(1/1.65,width/2,height/2);$('reset').onclick=fitWorld;
for(const id of ['layer-roads','layer-rail','layer-water','layer-places'])$(id).onchange=queue;
for(let h=0;h<24;h+=4){const o=document.createElement('option');o.value='b'+h;o.textContent=String(h).padStart(2,'0')+':00～'+String(h+3).padStart(2,'0')+':59（4時間）';timeSelect.append(o)}
for(let h=0;h<24;h++){const o=document.createElement('option');o.value='h'+h;o.textContent=String(h).padStart(2,'0')+':00～'+String(h).padStart(2,'0')+':59（1時間）';timeSelect.append(o)}
timeSelect.onchange=update;scaleSelect.onchange=update;metricSelect.onchange=update;scopeSelect.onchange=()=>applyView(true);unitSelect.onchange=()=>applyView(false);
canvas.addEventListener('wheel',e=>{e.preventDefault();zoomAt(e.deltaY<0?1.3:1/1.3,...eventPoint(e))},{passive:false});
// Hit test in projected world coordinates, independent of devicePixelRatio, CSS scale and canvas transform.
function inRing(p,ring){let inside=false;const [x,y]=p;for(let i=0,j=ring.length-1;i<ring.length;j=i++){const a=ring[i],b=ring[j];if((a[1]>y)!==(b[1]>y)&&x<(b[0]-a[0])*(y-a[1])/(b[1]-a[1])+a[0])inside=!inside}return inside}
function inPolygon(p,a){return a.polygons?.some(poly=>inRing(p,poly[0])&&!poly.slice(1).some(r=>inRing(p,r)))}
function hit(x,y){const p=unproject(x,y),b=[p[0],p[1],p[0],p[1]];
 if(!inPolygon(p,scopeUnion))return null;return query(index.areas,b).find(a=>inPolygon(p,a))?.group||null}
const touches=new Map();let start=null,pinch=null,moved=false;
function pinchState(){const p=[...touches.values()];return {x:(p[0][0]+p[1][0])/2,y:(p[0][1]+p[1][1])/2,d:Math.hypot(p[0][0]-p[1][0],p[0][1]-p[1][1])}}
canvas.addEventListener('pointerdown',e=>{if(!ready)return;canvas.setPointerCapture(e.pointerId);const p=eventPoint(e);touches.set(e.pointerId,p);if(touches.size===1){start=p;moved=false;pinch=null}else{moved=true;if(touches.size===2)pinch=pinchState()}closePopup();queue()});
canvas.addEventListener('pointermove',e=>{if(!touches.has(e.pointerId))return;const old=touches.get(e.pointerId),p=eventPoint(e);touches.set(e.pointerId,p);
 if(touches.size===2){const n=pinchState();if(pinch&&pinch.d>0&&n.d>0){const worldPoint=unproject(pinch.x,pinch.y);scale=clamp(scale*n.d/pinch.d,minScale,Math.max(minScale,220000));centerX=worldPoint[0]-(n.x-width/2)/scale;centerY=worldPoint[1]+(n.y-height/2)/scale;constrain();queue()}pinch=n;moved=true}
 else if(touches.size===1){if(start&&Math.hypot(p[0]-start[0],p[1]-start[1])>5)moved=true;if(moved){centerX-=(p[0]-old[0])/scale;centerY+=(p[1]-old[1])/scale;constrain();queue()}}
});
canvas.addEventListener('pointerup',e=>{if(!touches.has(e.pointerId))return;const p=eventPoint(e),click=touches.size===1&&!moved&&start&&Math.hypot(p[0]-start[0],p[1]-start[1])<=5;touches.delete(e.pointerId);pinch=null;if(click){const g=hit(...p);if(g)showPopup(g,...p)}if(!touches.size)start=null});
canvas.addEventListener('pointercancel',e=>{touches.delete(e.pointerId);pinch=null;moved=true;if(!touches.size)start=null});
async function init(){try{
 const files=await Promise.all(['roads.json','rail.json','areas.json','water.json','places.json','scope.json','wards.json'].map(p=>fetch(p).then(r=>{if(!r.ok)throw Error(p+' の読み込みに失敗');return r.json()})));
 roads=preprocess(files[0]);rail=preprocess(files[1]).filter(a=>['rail','subway','monorail','tram','light_rail','narrow_gauge','funicular'].includes(a.props.railway));areas=preprocess(files[2]);water=preprocess(files[3]);places=files[4].map(([name,x,y,kind])=>({name,p:merc(x,y),kind}));
 scope=preprocess(files[5]);allScopeUnion=preprocess({features:[{geometry:files[5].union,properties:{}}]})[0];cityScope=scope.find(a=>a.props.city==='大阪市');
 wards=preprocess(files[6]);if(!cityScope||wards.length!==24)throw Error('大阪市・24区の境界を確認できません');
 wardLabels=wards.map(a=>({name:a.props.city.replace(/^大阪市/,''),p:merc(...a.props.label),kind:'ward'}));
 cityPlaces=places.filter(p=>inPolygon(p.p,cityScope));
 const map=new Map();for(const layer of areas){const p=layer.props,key=p.city+'|'+p.town;let a=map.get(key);if(!a){a={city:p.city,town:p.town,hours:p.hours,total:p.total,area_m2:Number(p.area_m2),provisional:!!p.provisional,layers:[]};if(!Number.isFinite(a.area_m2)||a.area_m2<=0)throw Error('町丁目面積がありません：'+p.city+' '+p.town);map.set(key,a)}a.layers.push(layer);layer.group=a}allGroups=[...map.values()];
 const wardMap=new Map(wards.map(layer=>{const a={city:layer.props.city,town:'',hours:Array(24).fill(0),total:0,area_m2:Number(layer.props.area_m2),provisionalCount:0,townCount:0,isWard:true,layers:[layer]};if(!Number.isFinite(a.area_m2)||a.area_m2<=0)throw Error('区面積がありません：'+a.city);layer.group=a;return [a.city,a]}));
 cityGroups=allGroups.filter(a=>wardMap.has(a.city));
 for(const a of cityGroups){const g=wardMap.get(a.city);g.townCount++;g.total+=Number(a.total);g.provisionalCount+=Number(a.provisional);a.hours.forEach((v,h)=>g.hours[h]+=Number(v||0))}
 wardGroups=[...wardMap.values()];
 index={roads:grid(roads),rail:grid(rail),allAreas:grid(areas),cityTownAreas:grid(areas.filter(a=>wardMap.has(a.props.city))),wardAreas:grid(wards),water:grid(water)};
 ready=true;applyView(true);$('loading').remove();console.info('GO Map Ver.5.3',allGroups.length,'町丁目、大阪市',cityGroups.length,'町丁目、',wardGroups.length,'区');
 }catch(e){$('loading').textContent='地図の読み込みに失敗しました。オンラインで再読込してください。 '+e.message;console.error(e)}}
resize();if(width<=650)setPanel(true);addEventListener('resize',resize);if(window.visualViewport)window.visualViewport.addEventListener('resize',resize);
init();if('serviceWorker' in navigator&&location.protocol!=='file:'){navigator.serviceWorker.register('./sw.js').then(async()=>{await navigator.serviceWorker.ready;$('offline-status').textContent='オフライン利用準備完了';}).catch(()=>{$('offline-status').textContent='オフラインの準備に失敗しました';})}
