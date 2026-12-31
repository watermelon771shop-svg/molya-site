'use strict';
(()=>{
const $=s=>document.querySelector(s);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const norm=s=>String(s??'').toLocaleLowerCase('ru').replace(/ё/g,'е');
// слова без знаков: «v-bucks» → v, bucks; «10 000» → 10000; номер версии «1.500.7» остаётся одним словом
const joinNum=s=>s.replace(/(^|[^\d.])(\d{1,3}(?:[ \u00a0\u202f]\d{3})+)(?!\d)/g,(m,a,n)=>a+n.replace(/\D/g,'')); // без «(?<!»: старые iPhone его не понимают
const tokens=s=>joinNum(norm(s)).match(/\d+(?:\.\d+)+|[\p{L}\p{N}]+/gu)||[];
const isNum=w=>/^[\d.]+$/.test(w);
const isListing=u=>/^https:\/\/playerok\.com\//.test(u||'');
const reduced=()=>matchMedia('(prefers-reduced-motion: reduce)').matches;
const GROUPS=[['games','Игры'],['apps','Приложения'],['ai','Нейросети'],['other','Другое']];
const BUILTIN={discord:'assets/discord.svg',youtube:'assets/youtube.svg',kaspersky:'assets/kaspersky.svg'};
const CUR_NAMES={RUB:'Рубли',KZT:'Тенге',USD:'Доллары'};
const plural=(n,a,b,c)=>{const m=n%10,h=n%100;return n+' '+(m===1&&h!==11?a:m>=2&&m<=4&&(h<12||h>14)?b:c)};
const goods=n=>plural(n,'товар','товара','товаров');
const NEW_DAYS=14,isNew=p=>{const t=Date.parse(p.added||'');return t>0&&Date.now()-t<NEW_DAYS*864e5};
const newBadge=p=>isNew(p)?'<span class="badge-new">Новинка</span>':''; // метка «Новинка» (14 дней)
const TITLE='Каталог MolyaShop';

let data=null,rawText='',gen=0,rendered='',lastFetch=0,openedInPage=false,returnFocus=null,view=null,homeY=0;
let st={q:'',section:null,cat:null,tab:'all',more:0,cur:null};
const el={all:$('#all'),allGroups:$('#all-groups'),home:$('#home'),gifts:$('#gifts'),section:$('#section'),groups:$('#groups'),results:$('#results'),list:$('#list'),count:$('#count'),empty:$('#empty'),search:$('#search'),sheet:$('#sheet'),secList:$('#sec-list'),secMore:$('#sec-more-list'),secCats:$('#sec-cats'),secCur:$('#sec-cur')};

/* data */
function prepare(raw){
 const byPos=(a,b)=>(a.position??0)-(b.position??0);
 const sections=new Map(raw.sections.filter(s=>s.visible).sort(byPos).map(s=>[s.id,{...s,products:[],cats:[]}]));
 // вкладки внутри: сначала все остальные, в конце «Услуги», затем «Другое» (решение владельца)
 const tail=c=>c.slug==='services'?1:c.slug==='other'?2:0;
 const cats=new Map(raw.categories.filter(c=>c.visible&&sections.has(c.section_id)).sort((a,b)=>tail(a)-tail(b)||byPos(a,b)).map(c=>[c.id,{...c,n:0}]));
 const products=[];
 // товар может стоять в нескольких местах: category_id (главное) + extra_category_ids; в поиске — одна карточка
 raw.products.filter(p=>p.visible&&!p.deleted&&isListing(p.playerok_url)).sort(byPos).forEach(p=>{
  const places=[p.category_id,...(p.extra_category_ids||[])].filter(id=>cats.has(id)).map(id=>cats.get(id));
  if(!places.length)return;
  const [cat]=places,sec=sections.get(cat.section_id);
  const hay=norm([p.title,p.description,p.keywords,...places.flatMap(c=>{const s=sections.get(c.section_id);return [s.name,c.name,s.keywords,s.related]})].join(' '));
  // иконка карточки: в общем разделе (aggregate, например «Нейросети») — иконка бренда товара; если брендов несколько («Все нейросети») — иконка самого раздела
  const brands=[...new Set(places.map(c=>sections.get(c.section_id)).filter(s=>!s.aggregate))],brand=brands.length===1||!sec.aggregate?brands[0]||sec:sec,art=s=>s.aggregate?brand:s;
  const item={...p,price_text:money(p.price_text),cat,sec,art:art(sec),hay,words:tokens(hay),tw:tokens(p.title),secs:[...new Set(places.map(c=>c.section_id))]};products.push(item);
  places.forEach(c=>{const s=sections.get(c.section_id);if(s.products.some(x=>x.id===p.id))return;c.n++;s.products.push(c===cat?item:{...item,cat:c,sec:s,art:art(s)})});
 });
 cats.forEach(c=>{if(c.n)sections.get(c.section_id).cats.push(c)});
 const list=[...sections.values()].filter(s=>s.products.length);
 // порядок каталогов (решение владельца): закреплён полем order в catalog.json; каталоги без order — в конце, по числу товаров
 const first=['steam','telegram'],rank=s=>{const i=first.indexOf(s.id);return i<0?first.length:i};
 const ranked=[...list].sort((a,b)=>rank(a)-rank(b)||(a.order??999)-(b.order??999)||b.products.length-a.products.length||(a.position??0)-(b.position??0));
 // снятые товары: старая ссылка на такой товар открывает его каталог
 const gone=new Map(raw.products.filter(p=>p.deleted&&cats.has(p.category_id)).map(p=>[p.id,cats.get(p.category_id)]));
 const byId=new Map(products.map(p=>[p.id,p])),pick=ids=>(ids||[]).map(id=>byId.get(id)).filter(Boolean); // поля first («Витрина») и hits («Хиты») в catalog.json
 return {sections:list,ranked,products,gone,byId,reviews:String(raw.reviews||''),top:pick(raw.first),hits:pick((raw.hits||[]).filter(id=>!(raw.first||[]).includes(id))),secById:new Map(list.map(s=>[s.id,s]))};
}
function icon(s,img){
 const src=[img,s.image,BUILTIN[s.id]].find(u=>/^assets\/[\w.-]+$/.test(u||'')); // только локальные файлы: внешняя картинка = сторонний запрос
 return src?`<img class="ic" src="${esc(src)}" alt="" loading="lazy" decoding="async" width="96" height="96">`:`<span class="ic letter" aria-hidden="true">${esc((s.name||'M')[0])}</span>`;
}
// значки первого экрана грузим сразу, чтобы карточка не мелькала пустой; скрытые картинки не трогаем, иначе они тормозят видимые
const eager=(r,n)=>[...r.querySelectorAll('img')].filter(i=>i.offsetWidth).slice(0,n).forEach(i=>{i.loading='eager';i.decoding='sync'});
// цвет подложки: без style= в разметке (CSP без 'unsafe-inline'), ставим через CSSOM
const tintOf=s=>/^#[0-9a-f]{6}$/i.test(s.cover||'')?s.cover:''; // тот же фирменный цвет, что у обложек, разбавленный фоном
const tint=s=>{const c=tintOf(s);return c?`data-tint="${esc(c)}"`:''};
const applyTints=r=>{r.querySelectorAll('[data-tint]').forEach(e=>e.style.setProperty('--tint',e.dataset.tint))};
// цвет обложки в витрине на телефоне (поле каталога cover)
const cover=s=>/^#[0-9a-f]{6}$/i.test(s.cover||'')?`data-cover="${esc(s.cover)}"`:'';
const applyCovers=r=>{r.querySelectorAll('[data-cover]').forEach(e=>e.style.setProperty('--cover',e.dataset.cover))};
const setTint=(e,s)=>{const c=tintOf(s);c?e.style.setProperty('--tint',c):e.style.removeProperty('--tint')};
const CURS=[['RUB','Россия'],['KZT','Казахстан'],['USD','Global']];
const curOf=p=>(p.title.match(/\b(RUB|KZT|USD)\b/)||[])[1]||''; // валюта из названия «Пополнение 1100 RUB»
// показ названия: «1–3», «Standoff 2» и «2 USD» не рвутся на две строки (в данных и поиске всё как было)
const nice=t=>t.replace(/(\d)–(?=\d)/g,'$1–\u2060').replace(/(Standoff|Dota|\d) (?=2\b|RUB|KZT|USD|день|дня|дней)/g,'$1\u00a0');
// цена от 1000 с неразрывным пробелом: «1547 ₽» → «1 547 ₽»
const money=t=>(t||'').replace(/\d{4,}/g,n=>n.replace(/\B(?=(\d{3})+$)/g,'\u00a0'));
const sumOf=p=>+(p.title.replace(/[\s\u00a0]/g,'').match(/\d+/)||[0])[0];
const secHash=(s,c,cur)=>'#/'+encodeURIComponent(s.id)+(c?'/'+encodeURIComponent(c.slug):'')+(c&&cur?'/'+cur.toLowerCase():'');

/* «Все каталоги»: группы, внутри — порядок как в ленте */
function tile(s){
 return `<a class="tile tint" href="${secHash(s)}" ${tint(s)}>${icon(s)}<span><b>${esc(s.name)}</b></span></a>`;
}
function renderAll(){
 el.allGroups.innerHTML=GROUPS.map(([g,label])=>{
  const secs=data.ranked.filter(s=>(GROUPS.some(x=>x[0]===s.group_name)?s.group_name:'other')===g);
  if(!secs.length)return '';
  return `<section class="group" aria-labelledby="g-${g}"><h2 class="group__title" id="g-${g}">${label}</h2><nav class="tiles tiles--all" aria-label="${label}">${secs.map(tile).join('')}</nav></section>`;
 }).join('');
 applyTints(el.allGroups);eager(el.allGroups,12);
}

/* главная: лента каталогов + витрина */
const STRIP_N=15,SHOW_N=8;
const TABS=[['all','Все'],['accounts','Аккаунты'],['subscriptions','Подписки'],['currency','Пополнение'],['services','Услуги'],['other','Другое']];
const tabOf=p=>TABS.some(t=>t[0]===p.cat.slug&&t[0]!=='all')?p.cat.slug:'other';
function showcase(tab){ // по одному товару из каждого каталога: отмеченный "top":1, иначе первый
 const up=tab==='all'?[...data.top,...data.hits]:[],out=[...up],seen=new Set(out.map(p=>p.id)); // «Витрина» и «Хиты» стоят выше: здесь не повторяются
 data.ranked.forEach(s=>{
  if(out.some(p=>p.sec.id===s.id))return;
  // в общем каталоге («Нейросети») — только товары без своего бренда, чтобы бренд не повторялся
  const c=s.products.filter(p=>!seen.has(p.id)&&(tab==='all'||tabOf(p)===tab)&&(!s.aggregate||p.art===s));
  const big=[...s.cats].sort((a,b)=>b.n-a.n)[0]; // без отметки — товар из самого большого раздела каталога
  const keep=(s.show||[]).map(id=>c.find(x=>x.id===id)).find(Boolean); // закреплён полем каталога show: новые товары не меняют витрину
  const p=c.find(x=>x.top)||keep||c.find(x=>x.cat===big)||c[0];if(p){seen.add(p.id);out.push(p)}
 });
 return out.slice(up.length);
}
// обложка товара с Playerok (поле pic), целиком 4:3; нет обложки — иконка каталога. На карточке лёгкая версия «-s», большая — в окне и на широкой карточке
const pic=(p,big)=>/^assets\/pic-[\w-]+\.webp$/.test(p.pic||'')?`<img class="pic" src="${esc(big?p.pic:p.pic.replace('.webp','-s.webp'))}" alt="" loading="lazy" decoding="async" width="${big?960:600}" height="${big?720:450}">`:'';
function showCard(p){
 return `<article class="card card--show"><button class="card__open" type="button" data-id="${esc(p.id)}"><span class="show__head${p.pic?' has-pic':''}" ${cover(p.art)}>${pic(p)}<span class="show__ic">${icon(p.art,p.image)}</span><span class="show__name"><b>${esc(p.sec.name)}</b><small>${esc(p.cat.name)}</small></span></span><span class="card__body">${newBadge(p)?`<span class="badges badges--row">${newBadge(p)}</span>`:''}<span class="card__title card__title--clamp">${esc(nice(p.title))}</span>${p.price_text?`<span class="card__price">${esc(p.price_text)}</span>`:''}</span></button><a class="btn btn--primary ext" href="${esc(p.playerok_url)}" target="_blank" rel="noopener noreferrer" aria-label="Купить на Playerok: ${esc(nice(p.title))}">Купить</a></article>`;
}
function renderGroups(){
 $('#first').hidden=!data.top.length;$('#hits').hidden=!data.hits.length;if(data.reviews){$('#reviews').textContent=data.reviews;$('#reviews').setAttribute('aria-label',data.reviews+' на Playerok')} // рейтинг и число отзывов: поле reviews в catalog.json
 const r=data.ranked,rest=r.slice(STRIP_N);
 const si=s=>`<a class="si" href="${secHash(s)}">${icon(s)}<span class="si__name">${esc(s.name)}</span></a>`;
 const all=rest.length?`<a class="si si--all" href="#/all" aria-label="Все каталоги: ещё ${rest.length}"><span class="si__mini">${rest.slice(0,4).map(s=>icon(s)).join('')}</span><span class="si__name">+${rest.length}</span></a>`:'';
 el.groups.innerHTML=`<div class="strip-head"><h3>Каталоги</h3><a class="textlink" href="#/all">Все ${r.length} →</a></div>
<div class="strip-wrap"><button class="strip__nav strip__nav--prev" type="button" aria-label="Прокрутить назад" data-strip="-1">‹</button><nav class="strip" id="strip" aria-label="Каталоги">${r.slice(0,STRIP_N).map(si).join('')}${all}</nav><button class="strip__nav strip__nav--next" type="button" aria-label="Прокрутить вперёд" data-strip="1">›</button></div>
<section class="showcase" id="showcase" aria-labelledby="show-title"><h3 id="show-title">Ещё <span class="hl">товары</span></h3><div class="chips" id="show-tabs" role="group" aria-label="Тип товара"></div><nav class="show-cur" id="show-cur" aria-labelledby="show-cur-t" hidden><p id="show-cur-t">Пополнение Steam</p><div id="show-cur-list"></div></nav><div class="grid" id="show-list"></div><button class="btn btn--line show-more" id="show-more" type="button" hidden>Показать ещё</button></section>`;
 for(const [id,l] of [['#first-list',data.top],['#hits-list',data.hits]]){$(id).innerHTML=l.map(showCard).join('');applyCovers($(id))}eager($('#first-list'),6);eager($('#strip'),8);
 renderShowcase();
 $('#strip').addEventListener('scroll',stripNav,{passive:true});requestAnimationFrame(stripNav);
}
// стрелки ленты (≥960): пересчёт при показе главной и при изменении ширины окна — пока главная скрыта, размеров нет
function stripNav(){
 const sc=$('#strip');if(!sc||el.home.hidden)return;
 const l=sc.scrollLeft>=8,r=sc.scrollLeft+sc.clientWidth<sc.scrollWidth-8;
 $('.strip__nav--prev').hidden=!l;$('.strip__nav--next').hidden=!r;
 sc.classList.toggle('fade-l',l);sc.classList.toggle('fade-r',r); // край ленты плавно растворяется, пока есть что листать
}
window.addEventListener('resize',stripNav,{passive:true});
function renderShowcase(){
 const tabs=TABS.filter(([t])=>t==='all'||showcase(t).length);
 if(!tabs.some(t=>t[0]===st.tab))st.tab='all';
 const dir=setChips($('#show-tabs'),tabs.map(([t,l])=>`<button class="chip" type="button" data-tab="${t}" aria-pressed="${st.tab===t}">${l}</button>`).join(''),'show');
 const list=showcase(st.tab),n=SHOW_N*(1+st.more);
 $('#show-list').innerHTML=list.slice(0,n).map(showCard).join('');applyCovers($('#show-list'));slideIn($('#show-list'),dir);
 $('#show-more').hidden=list.length<=n;
 // «Пополнение»: сразу к нужной валюте в Steam (решение владельца)
 const cur=st.tab==='currency'?curLinks('btn btn--line'):'';
 $('#show-cur').hidden=!cur;$('#show-cur-list').innerHTML=cur;
 $('#showcase').dataset.show=st.tab;
}
el.groups.addEventListener('click',e=>{
 const t=e.target.closest('[data-tab]');if(t){st.tab=t.dataset.tab;st.more=0;renderShowcase();return}
 if(e.target.closest('#show-more')){const n=$('#show-list').children.length;st.more++;renderShowcase();if($('#show-more').hidden)$('#show-list').children[n]?.querySelector('.card__open').focus({preventScroll:true});return}
 const n=e.target.closest('[data-strip]');if(n){const sc=$('#strip');sc.scrollBy({left:+n.dataset.strip*sc.clientWidth*.8,behavior:reduced()?'auto':'smooth'});return}
 openCard(e);
});
function card(p,inSection,wide){
 // на странице каталога строка раздела повторяет выбранную вкладку — тогда её не показываем
 const path=inSection?(p.cat.slug===st.cat?'':esc(p.cat.name)):`<span class="card__sec">${esc(p.sec.name)}: </span>${esc(p.cat.name)}`;
 return `<article class="card"><button class="card__open" type="button" data-id="${esc(p.id)}"><span class="card__art tint${p.pic?' has-pic':''}" ${tint(p.art)} ${cover(p.art)}>${pic(p,wide)}<b class="card__name" aria-hidden="true">${esc(p.art.name)}</b>${newBadge(p)?`<span class="badges">${newBadge(p)}</span>`:''}${icon(p.art,p.image)}</span><span class="card__body">${newBadge(p)?`<span class="badges badges--row badges--phone">${newBadge(p)}</span>`:''}${path?`<span class="card__path">${path}</span>`:''}<span class="card__title">${esc(nice(p.title))}</span>${p.price_text?`<span class="card__price">${esc(p.price_text)}</span>`:''}</span></button><a class="btn btn--primary ext" href="${esc(p.playerok_url)}" target="_blank" rel="noopener noreferrer" aria-label="Купить на Playerok: ${esc(nice(p.title))}">Купить</a></article>`;
}
// пополнение Steam — строка «сумма, цена, Купить» (решение владельца); идущие подряд строки собираются в один список
const isTopup=p=>p.cat.slug==='currency'&&!!curOf(p);
const topupRow=(p,inSection)=>`<article class="trow"><button class="card__open" type="button" data-id="${esc(p.id)}">${inSection?'':icon(p.art,p.image)}<span class="card__title">${esc(p.title).replace(/^Пополнение\s+/,m=>`<span class="vh">${m}</span>`)}</span>${p.price_text?`<span class="card__price">${esc(p.price_text)}</span>`:''}</button><a class="btn btn--primary ext" href="${esc(p.playerok_url)}" target="_blank" rel="noopener noreferrer" aria-label="Купить на Playerok: ${esc(p.title)}">Купить</a></article>`;
function goodsHtml(list,inSection){
 let h='',rows='';const flush=()=>{if(rows)h+=`<div class="rows">${rows}</div>`;rows=''};
 for(const p of list){if(isTopup(p))rows+=topupRow(p,inSection);else{flush();h+=card(p,inSection,inSection&&list.length===1)}}
 flush();return h;
}
// запрос с ошибкой («стиим», «телеграмм») или в другой форме («пополнить» → «пополнение»): только если точных совпадений нет
const NOISE=new Set(['купить','куплю','заказать','хочу','нужен','нужна','нужно','цена','недорого','дешево','дешевый','дешевая','дешевые','где','как','для','на','в','и','с']);
function typo(a,b){ // не больше одной ошибки: лишняя, пропущенная, другая буква или две переставленные
 if(Math.abs(a.length-b.length)>1)return false;
 let i=0;while(i<a.length&&a[i]===b[i])i++;
 const x=a.slice(i),y=b.slice(i);
 return x.slice(1)===y.slice(1)||x.slice(1)===y||x===y.slice(1)||(x[0]===y[1]&&x[1]===y[0]&&x.slice(2)===y.slice(2));
}
const near=(w,x)=>!isNum(w)&&w.length>3&&x.length>3&&w[0]===x[0]&&typo(w,x); // в числах опечатки не прощаем
const form=(w,x)=>{let i=0;while(i<w.length&&w[i]===x[i])i++;return i>3&&i>=w.length-3&&/[а-я]/.test(w)};
function findGoods(words){
 const by=(ws,ok)=>ws.length?data.products.filter(p=>ws.every(w=>p.words.some(x=>ok(w,x)))):[];
 const exact=(w,x)=>isNum(w)?x===w:x.startsWith(w),near1=(w,x)=>exact(w,x)||near(w,x),any=(w,x)=>near1(w,x)||form(w,x);
 const main=words.filter(w=>!NOISE.has(w));
 for(const [ws,ok] of [[words,exact],[main,exact],[main,near1],[main,any]]){const r=by(ws,ok);if(r.length)return {hits:r,ws,ok}}
 return {hits:[],ws:words,ok:exact};
}
// суммы пополнений: «стим 1300 рублей», «5$», «9000 тенге»
const CUR_WORDS=[['RUB',/^(?:р|руб|рубл\p{L}*|rub|рф)$/u],['KZT',/^(?:тг|тенге|тэнге|теньге|kzt|кзт)$/u],['USD',/^(?:доллар\p{L}*|долл|бакс\p{L}*|usd|юсд)$/u]];
const curWord=w=>CUR_WORDS.find(([,r])=>r.test(w))?.[0];
const topups=()=>data.products.filter(p=>p.cat.slug==='currency'&&curOf(p));
const TOPUP_WORD=w=>['стим','steam','баланс','кошелек','сумма','сумму'].includes(w)||/^(?:пополн|попалн|закин)/.test(w)||near(w,'стим')||near(w,'steam');
function moneyQuery(q){ // {cur,n} — запрос только о пополнении; иначе null, и работает обычный поиск
 const ws=tokens(q.replace(/(\d+)\s*[кk](?=\s|$)/gi,'$1000').replace(/₽/g,' руб ').replace(/₸/g,' тенге ').replace(/\$/g,' usd ').replace(/(\d)(?=\p{L})/gu,'$1 ')).filter(w=>!NOISE.has(w));
 const cur=ws.map(curWord).find(Boolean)||null,nums=ws.filter(w=>/^\d+$/.test(w)),rest=ws.filter(w=>!curWord(w)&&!/^\d+$/.test(w));
 if(/^(?:тг|р)$/.test(ws.join())||nums.length>1||(!cur&&!nums.length)||!rest.every(TOPUP_WORD))return null;
 return {cur,n:nums.length?+nums[0]:null};
}
// «в-баксы», «v-bucks» — валюта Fortnite, а не доллары: пишем одним словом
// «кс 2», «cs go» — название игры одним словом
const vbucks=q=>q.replace(/(^|\s)(кс|cs) (?=(?:2|го|go)(?:\s|$))/g,'$1$2').replace(/(^|\s)[вv]-(?=бакс|buck)/g,(m,a)=>a+(/в/.test(m)?'в':'v')).replace(/^([вv]) (?=(?:бакс\p{L}*|bucks?)$)/u,'$1');
// точных совпадений нет, но одно из слов — каталог («фейсит 10 лвл», «дискорд нитро»): показываем его товары
const COMMON=new Set('games игры игра игр my premium премиум pro studio студио of оф by the up ап go го чат кап кут ток тик дед бай мод голос музыка монтаж обои живые ключ connect коннект dead mobile мобайл call duty колл кол war engine россия russia раша black русская остров island gear'.split(' '));
function sectionFor(words){
 const ok=(w,x)=>w===x||(w.length>5&&near(w,x))||(w.length>3&&x.startsWith(w)),ws=words.filter(w=>w.length>1&&!isNum(w)&&!COMMON.has(w)&&!NOISE.has(w));
 let best=null,top=0;
 data.ranked.forEach(s=>{const t=tokens(s.name+' '+(s.keywords||'')).filter(x=>!COMMON.has(x)),n=ws.filter(w=>t.some(x=>ok(w,x))).length;if(n>top){top=n;best=s}});
 return best;
}
// забыли переключить раскладку: «ыеуфь» → steam, «ntktuhfv» → телеграм
const EN="qwertyuiop[]asdfghjkl;'zxcvbnm,.`",RU='йцукенгшщзхъфывапролджэячсмитьбюё';
const flip=q=>[...q].map(c=>RU[EN.indexOf(c)]||EN[RU.indexOf(c)]||c).join('');
// в каталоге могут быть гости из соседних (FACEIT в CS2): свои товары выше
// при равных совпадениях выше вкладка, с которой открывается каталог: «стим» → пополнения
const lead=(p,s=p.sec)=>p.cat.slug===catOf(s)?0:1;
const ownFirst=(list,s)=>{const g=p=>data.byId.get(p.id).sec.id!==s.id;return [...list].sort((a,b)=>g(a)-g(b))};
function renderSearch(){
 let query=vbucks(st.q),words=tokens(query);
 const none=(q,w)=>!findGoods(w).hits.length&&!moneyQuery(q)&&!sectionFor(w);
 if(words.join('').length>2&&none(query,words)){const f=vbucks(flip(st.q)),w=tokens(f);if(!none(f,w)){query=f;words=w}}
 el.home.classList.toggle('is-searching',words.length>0); // поиск в шапке: результаты сразу под ней
 el.groups.hidden=words.length>0;el.results.hidden=!words.length;
 if(!words.length){el.list.innerHTML='';miss(false);return}
 // слово ищется с начала слова, а не внутри: «кс» найдёт «кс2», но не «робуксы»; совпадения в названии — выше
 let {hits,ws,ok}=findGoods(words);
 const m=moneyQuery(query),all=m?topups():[];let note='',ask=false,sec=null;
 if(m&&m.cur&&all.some(p=>curOf(p)===m.cur)){
  const list=all.filter(p=>curOf(p)===m.cur).sort((a,b)=>sumOf(a)-sumOf(b)),same=list.filter(p=>sumOf(p)===m.n);
  hits=m.n===null?list:same.length?same:list.sort((a,b)=>Math.abs(sumOf(a)-m.n)-Math.abs(sumOf(b)-m.n)).slice(0,4);
  if(m.n!==null&&!same.length)note='Такой суммы сейчас нет, ближайшие:';
 }else if(m&&all.length&&!hits.length){ask=true}
 // выше те, у кого слово в названии, и товары каталога, который так называется («gpt» → ChatGPT, а не «Нейросети»)
 const own=p=>tokens(p.sec.name+' '+(p.sec.keywords||''));
 const score=p=>{const o=own(p);return ws.reduce((n,w)=>n+(p.tw.some(x=>ok(w,x))?1:0)+(o.some(x=>ok(w,x))?2:0),0)};
 const sc=new Map(hits.map(p=>[p,score(p)]));// при равенстве: сначала товары самого каталога, пополнения — рубли, тенге, доллары по возрастанию суммы
 const cr=p=>isTopup(p)?CURS.findIndex(([c])=>c===curOf(p)):-1;
 if(!m?.cur)hits.sort((a,b)=>sc.get(b)-sc.get(a)||lead(a)-lead(b)||cr(a)-cr(b)||(isTopup(a)&&isTopup(b)?sumOf(a)-sumOf(b):0));
 // «робуксы 1000»: такого числа нет — показываем то же без числа
 if(!hits.length&&!ask&&!sectionFor(words)&&words.some(isNum)&&words.some(w=>!isNum(w))){hits=findGoods(words.filter(w=>!isNum(w))).hits;if(hits.length)note='Точного совпадения нет, похожие товары:'}
 if(!hits.length&&!ask&&(sec=sectionFor(words))){hits=ownFirst([...sec.products].sort((a,b)=>lead(a,sec)-lead(b,sec)||(isTopup(a)&&isTopup(b)?cr(a)-cr(b)||sumOf(a)-sumOf(b):0)),sec);note=`Точного совпадения нет. Вот что есть в каталоге ${sec.name}:`}
 el.list.innerHTML=goodsHtml(hits,false);applyTints(el.list);applyCovers(el.list);
 el.count.textContent=note||(hits.length?'Найдено: '+goods(hits.length):''); // при пустом результате хватает «Пока такого товара нет»
 el.empty.hidden=hits.length>0||ask;
 $('#count-say').textContent=el.count.textContent||(ask?'Такой суммы сейчас нет':NONE); // для экранного диктора
 $('#no-sum').hidden=!ask;
 if(ask)$('#no-sum-curs').innerHTML=curLinks('chip');
 // ничего не нашлось — плитка каталога: если слово из его "fallback" (например, ИИ → «Нейросети»), иначе «Другие игры»
 const fb=s=>tokens(s.fallback).some(f=>words.some(w=>w.length>1&&f.startsWith(w)));
 const alt=!hits.length&&!ask&&(data.sections.find(s=>s.fallback&&fb(s))||data.secById.get('other-games'));$('#empty-more').hidden=!alt;
 $('#empty-sec').innerHTML=alt?`<nav class="tiles tiles--all tiles--one" aria-label="Каталог">${tile(alt)}</nav>`:'';applyTints($('#empty-sec')); // сам каталог, товары — после нажатия
 // и три товара: из угаданного каталога («миджорни» → «Нейросети»), иначе с витрины
 const some=hits.length||ask?[]:(alt&&alt.fallback&&fb(alt)?ownFirst([...alt.products].sort((a,b)=>lead(a,alt)-lead(b,alt)),alt):data.top).slice(0,3),g=$('#empty-goods');
 g.hidden=!some.length;$('#empty-acts').hidden=el.empty.hidden;g.innerHTML=goodsHtml(some,false);applyTints(g);applyCovers(g);
 miss(!hits.length&&!ask);
}
/* Запрос, по которому ничего нет, после 2 секунд тишины уходит в функцию Cloudflare (functions/api/miss.js):
   только текст, без cookie, один раз за посещение. Любая ошибка — просто без строки «Мы записали». */
const NONE='Пока такого товара нет',SAVED=NONE+'. Мы записали ваш запрос 💛';
const MISS_URL=/(^|\.)molya\.shop$/.test(location.hostname)?'https://api.molya.shop/api/miss':'/api/miss'; // molya.shop лежит на GitHub Pages, там функций нет
let missT=0,missQ='',sent={};try{sent=JSON.parse(sessionStorage.getItem('miss'))||{}}catch{}
const missText=q=>{const t=sent[q]===1?SAVED:NONE;if($('#empty-title').textContent!==t)$('#empty-title').textContent=t;if(sent[q]===1)$('#count-say').textContent=t};
function miss(none){
 const q=none?norm(el.search.value).trim().replace(/\s+/g,' '):'';
 if(none)missText(q);
 if(q===missQ)return; // каталог обновился, запрос тот же: отсчёт не начинаем заново
 clearTimeout(missT);missQ=q;const n=[...q].length;
 if(n>2&&n<51&&!(q in sent))missT=setTimeout(sendMiss,2000,q);
}
async function sendMiss(q){
 const put=v=>{sent[q]=v;try{sessionStorage.setItem('miss',JSON.stringify(sent))}catch{}};put(0);
 const stop=new AbortController(),t=setTimeout(()=>stop.abort(),6000);
 try{
  const r=await fetch(MISS_URL,{method:'POST',body:JSON.stringify({q}),credentials:'omit',cache:'no-store',signal:stop.signal});
  if(r.ok&&(await r.json()).saved===true){put(1);if(missQ===q)missText(q)}
 }catch{}
 clearTimeout(t);
}
function renderHome(){
 const x=$('#strip')?.scrollLeft||0; // при обновлении каталога лента остаётся на месте
 renderGroups();renderAll();renderSearch();
 if(x)$('#strip').scrollLeft=x;
}

// ссылки сразу на нужную валюту пополнений (валюта видна, только если в ней есть товары)
function curLinks(cls){
 return CURS.map(([c])=>{const p=topups().find(p=>curOf(p)===c);return p?`<a class="${cls}" href="${secHash(p.sec,p.cat,c)}">${CUR_NAMES[c]}</a>`:''}).join('');
}

/* вкладки: кнопки остаются на месте (фокус не теряется), плашка .pill переезжает к выбранной */
const EASE='cubic-bezier(.2,.8,.2,1)';
const pillRO=window.ResizeObserver&&new ResizeObserver(es=>new Set(es.map(e=>e.target.closest('.chips'))).forEach(r=>{if(r&&placePill(r,false))seeChip(r,false)}));
function placePill(row,move){
 const b=row.querySelector('[aria-pressed=true]');let i=row.querySelector('.pill');
 if(!b||!b.offsetWidth)return false; // ряд ещё скрыт: поставит ResizeObserver, когда появится
 if(!i){i=document.createElement('i');i.className='pill';i.setAttribute('aria-hidden','true');row.append(i);move=false}
 if(!move)i.style.transition='none';
 i.style.width=b.offsetWidth+'px';i.style.height=b.offsetHeight+'px';i.style.transform=`translate(${b.offsetLeft}px,${b.offsetTop}px)`;
 if(!move){void i.offsetWidth;i.style.transition=''}
 return true;
}
function moreChips(row){row.classList.toggle('has-more',row.scrollWidth-row.clientWidth-row.scrollLeft>8)}
function seeChip(row,smooth){ // выбранная вкладка всегда на экране
 const b=row.querySelector('[aria-pressed=true]');
 if(b&&row.scrollWidth>row.clientWidth)row.scrollTo({left:b.offsetLeft-(row.clientWidth-b.offsetWidth)/2,behavior:smooth&&!reduced()?'smooth':'auto'});
 moreChips(row);
}
function setChips(row,html,set){ // set — чьи это вкладки; возвращает сторону, куда перешли: -1, 0 или 1
 const box=document.createElement('div');box.innerHTML=html;
 const now=[...box.children],old=[...row.querySelectorAll('.chip')],key=x=>JSON.stringify(x.dataset)+x.textContent,on=x=>x.getAttribute('aria-pressed')==='true';
 const same=row.dataset.set===set&&old.length===now.length&&old.every((x,i)=>key(x)===key(now[i])),from=old.findIndex(on),to=now.findIndex(on);
 if(same){if(from===to)return 0;old.forEach((x,i)=>x.setAttribute('aria-pressed',String(i===to)))}
 else{
  if(row.dataset.set===undefined){row.addEventListener('scroll',()=>moreChips(row),{passive:true});if(pillRO)pillRO.observe(row)}
  row.dataset.set=set;row.replaceChildren(...now);if(pillRO)now.forEach(x=>pillRO.observe(x));
 }
 if(placePill(row,same))seeChip(row,same);
 return same?Math.sign(to-from):0;
}
const slides=new WeakMap();
function slideIn(list,dir){ // новые карточки чуть выезжают с той стороны, куда перешли; быстрые касания не копятся
 slides.get(list)?.cancel();
 if(dir&&!reduced()&&list.animate)slides.set(list,list.animate([{transform:`translateX(${dir*14}px)`,opacity:.55},{transform:'none',opacity:1}],{duration:200,easing:EASE}));
}

/* section page */
const hashNow=s=>{const c=s.cats.find(x=>x.slug===st.cat);return secHash(s,c,c&&c.slug==='currency'?st.cur:null)};
const catOf=(s,cat)=>{const has=c=>s.cats.some(x=>x.slug===c);return has(cat)?cat:has(s.start_cat)?s.start_cat:s.cats.reduce((a,b)=>b.n>a.n?b:a).slug}; // без «Все»: start_cat каталога, иначе вкладка, где больше всего товаров (при равенстве — первая)
function renderSection(){
 const s=data.secById.get(st.section);if(!s)return;
 st.cat=catOf(s,st.cat);
 const a=document.activeElement,keep=el.section.contains(a)&&a.closest('.card__open')?.dataset.id; // фокус на карточке сохраняем
 $('#sec-art').innerHTML=icon(s);setTint($('#sec-art'),s);
 $('#sec-title').textContent=s.name;
 const chip=(slug,label,n)=>`<button class="chip" type="button" data-cat="${esc(slug)}" aria-pressed="${st.cat===slug}">${esc(label)}</button>`;
 el.secCats.hidden=!s.cats.length; // вкладка видна, даже если раздел один
 let dir=setChips(el.secCats,s.cats.map(x=>chip(x.slug,x.name,x.n)).join(''),s.id);
 let list=s.products.filter(p=>p.cat.slug===st.cat);
 // «Пополнение баланса»: кнопки валют, по умолчанию рубли, внутри — по возрастанию суммы (решение владельца)
 const curs=st.cat==='currency'?CURS.filter(([c])=>list.some(p=>curOf(p)===c)):[];
 if(!curs.some(([c])=>c===st.cur))st.cur=curs[0]?.[0]||null;
 el.secCur.hidden=!curs.length;
 dir=setChips(el.secCur,curs.map(([c,l])=>`<button class="chip" type="button" data-cur="${c}" aria-pressed="${st.cur===c}">${l} <span>(${c})</span></button>`).join(''),s.id)||dir;
 if(curs.length)list=list.filter(p=>curOf(p)===st.cur).sort((a,b)=>sumOf(a)-sumOf(b));
 el.secList.innerHTML=goodsHtml(list,true);applyTints(el.secList);applyCovers(el.secList);eager(el.secList,6);slideIn(el.secList,dir);
 // под открытой вкладкой товары остальных вкладок; в каталоге один товар — похожие; в Steam ничего (решение владельца)
 const one=s.products.length===1,rest=s.id==='steam'?[]:one?similar(s.products[0]):ownFirst(s.cats.filter(c=>c.slug!==st.cat).flatMap(c=>s.products.filter(p=>p.cat.slug===c.slug)),s);
 $('#sec-more').hidden=!rest.length;$('#sec-more-title').textContent=one?'Похожие товары':'Ещё в '+(s.id==='neyroseti'?'Нейросетях':s.name);
 el.secMore.innerHTML=rest.map(p=>card(p,!one)).join('');applyTints(el.secMore);applyCovers(el.secMore);
 rendered=gen+'|'+s.id+'|'+st.cat+'|'+(st.cur||'');
 if(keep)el.section.querySelector(`.card__open[data-id="${CSS.escape(keep)}"]`)?.focus({preventScroll:true});
 document.title=s.name+' — MolyaShop';
}
el.secCats.addEventListener('click',e=>{
 const b=e.target.closest('button');if(!b||!data)return;
 st.cat=b.dataset.cat||null;const s=data.secById.get(st.section);
 history.replaceState(history.state,'',location.pathname+location.search+secHash(s,st.cat&&s.cats.find(x=>x.slug===st.cat)));
 renderSection();
});

el.secCur.addEventListener('click',e=>{const b=e.target.closest('button');if(!b||!data)return;st.cur=b.dataset.cur;const s=data.secById.get(st.section);history.replaceState(history.state,'',location.pathname+location.search+hashNow(s));renderSection()});

/* search */
// поле поиска стоит в закреплённой шапке на любой ширине; длинная подсказка только там, где помещается
const wide=matchMedia('(min-width:960px)');
function searchHint(){el.search.placeholder=wide.matches?'Найти: TikTok, Steam, Office…':'Поиск'}
searchHint();wide.addEventListener?wide.addEventListener('change',searchHint):wide.addListener(searchHint);
function clearSearch(){st.q='';el.search.value='';if(data)renderSearch()}
function resetSearch(){clearSearch();el.search.focus({preventScroll:true})}
el.search.addEventListener('input',()=>{
 st.q=norm(el.search.value).trim();if(data)renderSearch();
 if(view!=='home'){if(st.q){homeY=0;location.hash='#/'}} // поиск из любого места открывает результаты на главной
 else window.scrollTo(0,0);
});
el.search.addEventListener('keydown',e=>{if(e.key==='Enter')el.search.blur()});
document.addEventListener('touchmove',()=>{if(document.activeElement===el.search)el.search.blur()},{passive:true}); // листают результаты — убираем клавиатуру
$('.skip').addEventListener('click',e=>{if(!view)return;e.preventDefault();const m=el[view];m.tabIndex=-1;m.focus({preventScroll:true});m.scrollIntoView()}); // «Перейти к каталогу» ведёт к открытой странице
document.querySelectorAll('[data-nav=home],.brand,.back[href="#/"]').forEach(a=>a.addEventListener('click',()=>{clearSearch();homeY=0;if(view==='home')window.scrollTo({top:0,behavior:reduced()?'auto':'smooth'})}));
$('#reset').addEventListener('click',resetSearch);
document.querySelectorAll('[data-reset]').forEach(b=>b.addEventListener('click',resetSearch));
const openCard=e=>{
 const b=e.target.closest('.card__open');if(!b)return;
 returnFocus=b;openedInPage=true;location.hash='#/product/'+encodeURIComponent(b.dataset.id);
};
$('#first-list').addEventListener('click',openCard);$('#hits-list').addEventListener('click',openCard);el.list.addEventListener('click',openCard);$('#empty-goods').addEventListener('click',openCard);el.secList.addEventListener('click',openCard);el.secMore.addEventListener('click',openCard);

/* product sheet */
const sheetPanel=el.sheet.querySelector('.sheet__panel');
let under=null,underY=0,sheetOn=false,sheetT=0,shownAt=0; // окно открыто; после закрытия оно уезжает 240 мс и скрывается через 350
function showSheet(p){
 $('#sheet-art').innerHTML=pic(p,1)||icon(p.art,p.image);$('#sheet-art').classList.toggle('has-pic',!!pic(p,1));setTint($('#sheet-art'),p.art);
 $('#sheet-path').innerHTML=`<a class="textlink" href="${secHash(p.sec,p.cat,curOf(p))}">Каталог ${esc(p.sec.name)}</a>`;
 $('#sheet-title').textContent=nice(p.title);$('#sheet-path').insertAdjacentHTML('beforeend',newBadge(p)?` <span class="badges badges--inline">${newBadge(p)}</span>`:'');
 const d=sheetDesc(p);$('#sheet-desc').textContent=d;$('#sheet-desc').hidden=!d;
 const pr=$('#sheet-price');pr.textContent=p.price_text||'';pr.hidden=!p.price_text;
 // «Что вы получите»: строки товара (gets), иначе общие для раздела; нет ни тех, ни других — прежняя фраза
 const gets=p.gets||p.cat.gets||[];$('#sheet-note').hidden=!!gets.length;$('#sheet-gets').hidden=!gets.length;
 $('#gets-list').replaceChildren(...gets.map(t=>{const li=document.createElement('li');li.textContent=t;return li}));
 $('#sheet-buy').href=p.playerok_url;
 renderSimilar(p);
 document.title=p.title+' — MolyaShop';
 if(!sheetOn){
  sheetOn=true;shownAt=performance.now();clearTimeout(sheetT);el.sheet.hidden=false;sheetPanel.scrollTop=0;document.documentElement.classList.toggle('bar',innerWidth>document.documentElement.clientWidth);document.documentElement.classList.add('locked');
  requestAnimationFrame(()=>requestAnimationFrame(()=>{if(sheetOn)el.sheet.classList.add('is-open')}));
 }
 $('#sheet-buy').focus({preventScroll:true});
}
// описание без общей фразы (она уже есть в плашке под ценой) и без пересказа названия
const STD_DESC='Способ получения и условия указаны в объявлении.';
const STOP=new Set(['и','с','со','в','во','на','по','для','без','от','до','из','к','а','the']);
function sheetDesc(p){
 const d=String(p.description||'').replace(STD_DESC,'').trim();if(!d)return '';
 const tw=tokens(p.title),stem=w=>w.slice(0,Math.max(3,Math.min(5,w.length-1)));
 const same=tokens(d).filter(w=>!STOP.has(w)).every(w=>tw.some(t=>t.startsWith(stem(w))||w.startsWith(stem(t))));
 return same?'':d;
}
// близкие по смыслу каталоги: их товары идут в «Похожие» после товаров своего каталога (решение владельца)
const NEAR=[['windows','word','kaspersky','adobe','autodesk'],['cs2','faceit'],['chatgpt','claude','deepseek','neyroseti'],['rust','stalcraft','twitch'],['youtube','spotify','tiktok','capcut'],['voicemod','soundpad','fl-studio']];
// «Часто берут вместе»: 2–3 товара. Список вручную: поле with у товара или вкладки; иначе из того же каталога:
// сначала другие вкладки (та же вкладка чаще замена, а не пара), внутри выше витрина и хиты; пополнений не больше одного
function together(p){
 const s=data.byId.get(p.id).sec,up=new Set([...data.top,...data.hits].map(x=>x.id)),w=x=>(x.cat.slug===p.cat.slug?2:0)+(up.has(x.id)?0:1);
 const own=(p.with||data.byId.get(p.id).cat.with||[]).filter(id=>id!==p.id).map(id=>data.byId.get(id)).filter(Boolean).slice(0,3);if(own.length>1)return own;
 let sums=curOf(p)?1:0;
 const l=s.products.filter(x=>x.id!==p.id).sort((a,b)=>w(a)-w(b)).filter(x=>!curOf(x)||!sums++).slice(0,3);
 return l.length>1?l:[];
}
function similar(p,n=4,skip=[]){
 const out=[],seen=new Set([p.id,...skip.map(x=>x.id)]),add=x=>{if(out.length<n&&!seen.has(x.id)){seen.add(x.id);out.push(x)}};
 const goods=id=>data.secById.get(id)?.products||[],cur=curOf(p),home=x=>data.byId.get(x.id).sec.id;
 if(cur){ // пополнение: соседние суммы в той же валюте
  const l=goods(p.sec.id).filter(x=>curOf(x)===cur).sort((a,b)=>sumOf(a)-sumOf(b)),i=l.findIndex(x=>x.id===p.id);
  l.slice(Math.max(0,Math.min(i-2,l.length-n-1))).slice(0,n+1).forEach(add);
 }
 // свой каталог: сначала его собственные товары (та же вкладка, затем остальные), потом гости из других каталогов
 const base=data.byId.get(p.id),own=goods(base.sec.id),mine=own.filter(x=>home(x)===base.sec.id);
 mine.filter(x=>x.cat.slug===base.cat.slug).forEach(add);mine.forEach(add);own.forEach(add);
 // товар стоит ещё в одном каталоге: соседи по его вкладке там
 base.secs.slice(1).forEach(id=>{const l=goods(id),me=l.find(x=>x.id===p.id);l.filter(x=>x.cat.slug===me?.cat.slug).forEach(add)});
 // близкие каталоги по очереди: по одному товару из каждого, затем по второму
 const near=[...new Set(NEAR.filter(g=>g.some(id=>base.secs.includes(id))).flat())].map(goods);
 for(let i=0;out.length<n&&near.some(l=>l[i]);i++)near.forEach(l=>{if(l[i])add(l[i])});
 return out;
}
function renderSimilar(p){const t=together(p);simList('together',t);simList('similar',similar(p,4,t))}
function simList(id,list){
 const box=$(`#${id}-list`);$('#sheet-'+id).hidden=!list.length;
 box.innerHTML=list.map(x=>`<button class="sim" type="button" data-id="${esc(x.id)}"><span class="sim__art tint" ${tint(x.art)}>${icon(x.art,x.image)}</span><span class="sim__body"><span class="sim__title">${esc(nice(x.title))}</span>${x.price_text?`<span class="sim__price">${esc(x.price_text)}</span>`:''}</span></button>`).join('');applyTints(box);
}
sheetPanel.addEventListener('click',e=>{
 const b=e.target.closest('.sim');if(!b||!data)return;const q=data.byId.get(b.dataset.id);if(!q)return;
 history.replaceState(history.state,'',location.pathname+location.search+'#/product/'+encodeURIComponent(q.id)); // без новой записи в истории: «назад» закрывает окно
 shownAt=performance.now();showSheet(q);sheetPanel.scrollTo({top:0,behavior:reduced()?'auto':'smooth'});
});
function hideSheet(){
 if(!sheetOn)return false;
 sheetOn=false;el.sheet.classList.remove('is-open');
 sheetT=setTimeout(()=>{el.sheet.hidden=true},350); // уже невидимое окно ещё ловит второе касание по крестику
 document.documentElement.classList.remove('locked');
 let f=returnFocus;
 if(f&&!f.isConnected)f=document.querySelector(`.card__open[data-id="${CSS.escape(f.dataset.id||'')}"]`);
 if(!f&&view==='section')f=$('#sec-title'); // открыли по прямой ссылке
 if(f)f.focus({preventScroll:true});
 returnFocus=null;return true;
}
function closeSheet(){
 if(!sheetOn)return;
 if(openedInPage){openedInPage=false;history.back();return}
 const s=view==='section'&&data.secById.get(st.section);
 history.replaceState(history.state,'',location.pathname+location.search+(s?hashNow(s):view==='all'?'#/all':''));
 hideSheet();route();
}
// второе касание двойного нажатия приходится уже на окно: не даём ему случайно открыть Playerok или закрыть окно
el.sheet.addEventListener('click',e=>{if(e.detail&&(!sheetOn||performance.now()-shownAt<350)){e.preventDefault();e.stopPropagation()}},true);
el.sheet.addEventListener('click',e=>{if(e.target.closest('[data-close]'))closeSheet()});

const trap=(e,panel)=>{
 const f=[...panel.querySelectorAll('a[href],button')];const first=f[0],last=f[f.length-1];
 if(e.shiftKey&&(document.activeElement===first||!panel.contains(document.activeElement))){e.preventDefault();last.focus()}
 else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus()}
};
document.addEventListener('keydown',e=>{
 if(!sheetOn)return;
 if(e.key==='Escape'){e.preventDefault();closeSheet();return}
 if(e.key==='Tab')trap(e,sheetPanel);
});

/* views */
function show(name){
 if(view===name)return false;
 if(view==='home')homeY=window.scrollY;
 el.home.hidden=name!=='home';el.section.hidden=name!=='section';el.gifts.hidden=name!=='gifts';el.all.hidden=name!=='all';
 const from=view;view=name;
 if(name!=='home')el.search.value='';else if(norm(el.search.value).trim()!==st.q)el.search.value=st.q; // на других страницах поле пустое, «назад» возвращает запрос
 document.querySelectorAll('[data-nav]').forEach(a=>{const on=a.dataset.nav===name||(name==='section'&&a.dataset.nav==='all');on?a.setAttribute('aria-current','page'):a.removeAttribute('aria-current')});
 if(from&&!reduced()&&el[name].animate)el[name].animate([{opacity:.4},{opacity:1}],{duration:160,easing:'ease-out'});
 if(name==='home'){requestAnimationFrame(stripNav);if(from)requestAnimationFrame(()=>window.scrollTo(0,homeY))}
 return true;
}

/* routing: #/ · #/<section> · #/<section>/<category> · #/steam/currency/usd · #/product/<id> · #/gifts (старая #gift) · #catalog · #how */
function scrollToEl(node){if(node)node.scrollIntoView({behavior:reduced()?'auto':'smooth',block:'start'})}
function route(){
 const h=location.hash;
 if(h==='#gift'){history.replaceState(history.state,'',location.pathname+location.search+'#/gifts');route();return} // старая ссылка на окно подарка
 const parts=h.startsWith('#/')?h.slice(2).split('/').map(x=>{try{return decodeURIComponent(x)}catch{return x}}):[];
 const head=parts[0]||'';
 if(head==='product'){
  if(!data)return;
  const p=data.byId.get(parts[1]||'');
  if(p){
   if(view==='gifts'&&under){show(under);window.scrollTo(0,underY)} // «Назад» со страницы подарка: за окном та же страница, что была
   else if(!view||view==='gifts')openSection(p.sec.id,p.cat.slug,false,curOf(p)||null); // за окном — каталог на вкладке этого товара
   showSheet(p);return;
  }
  const g=data.gone.get(parts[1]);
  if(g){history.replaceState(history.state,'',location.pathname+location.search+(data.secById.has(g.section_id)?secHash({id:g.section_id},g):'#/all'));route();return}
  history.replaceState(history.state,'',location.pathname+location.search);
 }
 const closed=hideSheet();openedInPage=false;
 if(!data&&view==='gifts'&&head&&head!=='gifts'){show('home');return} // каталог не загрузился: «Повторить» на главной
 if(head==='all'){
  if(!data)return;
  if(show('all')){document.title='Все каталоги — MolyaShop';window.scrollTo(0,0);$('#all-title').focus({preventScroll:true})}
  return;
 }
 if(head==='gifts'){
  if(view!=='gifts'){under=closed?view:null;underY=window.scrollY}
  if(show('gifts')){document.title='Подарок за три покупки — MolyaShop';window.scrollTo(0,0);$('#gifts-title').focus({preventScroll:true})}
  return;
 }
 if(head){
  if(!data)return;
  if(data.secById.has(head)){
   const cur=(parts[2]||'').toUpperCase();openSection(head,parts[1]||null,true,CURS.some(([c])=>c===cur)?cur:null);
   if(parts[1]&&parts[1]!==st.cat){const s=data.secById.get(head);history.replaceState(history.state,'',location.pathname+location.search+secHash(s,s.cats.find(x=>x.slug===st.cat)))} // неверная вкладка в ссылке → настоящая
   return;
  }
  history.replaceState(history.state,'',location.pathname+location.search);
 }
 const changed=show('home');document.title=TITLE;
 if(h==='#catalog'||h==='#how'){requestAnimationFrame(()=>scrollToEl(document.querySelector(h)));return}
 if(!changed&&!closed&&h==='#/')window.scrollTo(0,0);
}
function openSection(id,cat,focus,cur){
 const same=view==='section'&&st.section===id,s=data.secById.get(id);
 if(!same)st.cur=cur||null; // Steam каждый раз открывается на рублях, если в ссылке нет валюты
 st.section=id;document.title=s.name+' — MolyaShop';
 // тот же каталог и та же вкладка уже на экране — не перерисовываем (иначе пропадает фокус на карточке)
 if(!(same&&rendered===gen+'|'+id+'|'+catOf(s,cat||st.cat)+'|'+(cur||st.cur||''))){st.cat=cat;if(cur)st.cur=cur;renderSection()}
 if(show('section')||!same){window.scrollTo(0,0);if(focus)$('#sec-title').focus({preventScroll:true})}
}
// «назад» и «вперёд» возвращают на то же место: прокрутка хранится для каждой записи истории (и после перезагрузки вкладки)
history.scrollRestoration='manual';
let ys={},key='',qs={}; // qs — запрос поиска для каждой записи
try{ys=JSON.parse(sessionStorage.getItem('ys'))||{};qs=JSON.parse(sessionStorage.getItem('qs'))||{}}catch{}
const keep=()=>{ys[key]=window.scrollY;qs[key]=st.q;try{sessionStorage.setItem('ys',JSON.stringify(ys));sessionStorage.setItem('qs',JSON.stringify(qs))}catch{}};
function entry(){ // ключ текущей записи; false — запись новая
 const k=history.state?.k;key=k||Date.now().toString(36)+Math.random().toString(36).slice(2,6);
 if(!k)history.replaceState({k:key},'');
 return !!k;
}
function restore(){const y=ys[key];if(y===undefined||sheetOn)return;if(view==='home')homeY=y;window.scrollTo(0,y)}
window.addEventListener('hashchange',()=>{keep();const old=entry(),q=qs[key]||'';
 if(old&&/^(#\/)?$/.test(location.hash)&&q!==st.q){st.q=q;el.search.value=q;if(data)renderSearch()}
 route();if(old)restore()});
window.addEventListener('pagehide',keep);
document.addEventListener('visibilitychange',()=>{if(document.hidden)keep()});

/* gifts view: карта со штампами. Хранится только в браузере покупателя; номера и порядок подарков — как в ответе бота */
const GIFTS=[[1,'База 99\u00a0000 игр Steam'],[2,'Пак подарков'],[3,'Мегапак монтажёра']];
const LEFT=['Ещё 3 покупки до подарка','Ещё 2 покупки до подарка','Ещё 1 покупка до подарка','Карта заполнена! Выберите подарок'];
const STAMP='<svg viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="46" stroke-width="5"/><circle cx="50" cy="50" r="38" stroke-width="2"/><path d="M50 21l8.700 18.200 20 2.500-14.700 13.800 3.800 19.800L50 65.600 32.200 75.300 36 55.500 21.300 41.700l20-2.500z"/></svg>';
const BOX='<svg viewBox="0 0 84 78" aria-hidden="true"><rect class="b" x="14" y="36" width="56" height="36" rx="4"/><path class="w" d="M37 36h10v36H37z"/><g><rect class="l" x="9" y="24" width="66" height="13" rx="4"/><path class="w" d="M37 24h10v13H37z"/><path class="r" d="M42 24C30 24 24 18 27 11s14 0 15 13c1-13 12-20 15-13s-3 13-15 13z"/></g></svg>';
const pause=ms=>new Promise(r=>setTimeout(r,ms));
let cardN=0,cardPick=null,cardBusy=false;
try{const s=JSON.parse(localStorage.getItem('gift-card'));if(s&&[1,2,3].includes(s.n)){cardN=s.n;if(s.n===3&&GIFTS.some(g=>g[0]===s.pick))cardPick=s.pick}}catch{}
const saveCard=()=>{try{localStorage.setItem('gift-card',JSON.stringify({n:cardN,pick:cardPick}))}catch{}};
$('#stc-gifts').innerHTML=GIFTS.map(([n,name])=>`<button class="stc__g" type="button" data-n="${n}" aria-pressed="false">${BOX}<b>№${n}</b><span>${esc(name)}</span></button>`).join('');
function drawFront(n){
 [...document.querySelectorAll('.stc__c')].forEach((c,i)=>{const on=i<n;if(c.classList.contains('on')!==on){c.classList.toggle('on',on);c.innerHTML=on?STAMP:i+1}});
 $('#stc-row').setAttribute('aria-label',`Отмечено покупок: ${n} из 3`);
 $('#stc-left').textContent=LEFT[n];$('#stc-undo').hidden=!n;
}
const seat=n=>{$('#stc-row').dataset.at=Math.min(n,2)}; // в каком круге спит Искорка
function drawPick(){
 document.querySelectorAll('.stc__g').forEach(b=>b.setAttribute('aria-pressed',String(+b.dataset.n===cardPick)));
 $('#stc-picked').hidden=cardPick===null;$('#copy-status').textContent='';$('#gift-message').hidden=true;
 if(cardPick!==null)$('#stc-pick').innerHTML=`<b>Ваш выбор: подарок №${cardPick}.</b> Запомните номер, он понадобится в чате`;
}
function askNew(on){$('#stc-ask').hidden=!on;$('#stc-new').hidden=$('#stc-undo3').hidden=on}
const side=full=>{$('#stc-front').hidden=full;$('#stc-back').hidden=!full}; // hidden: обратная сторона недоступна мыши, клавиатуре и диктору
async function turn(full){
 const c=$('#stc');
 if(!reduced()){c.classList.add('is-edge');await pause(180)}
 side(full);
 if(!reduced()){void c.offsetWidth;c.classList.remove('is-edge');await pause(180)}
}
// одно действие за раз: пока идёт движение, остальные нажатия не действуют
async function act(fn){
 if(cardBusy)return;cardBusy=true;$('#stc').setAttribute('aria-busy','true');
 try{await fn()}finally{cardBusy=false;$('#stc').removeAttribute('aria-busy')}
}
const focusTo=s=>{if(view==='gifts')$(s).focus({preventScroll:true})};
const say=t=>{$('#stc-say').textContent=t};
$('#stc-add').addEventListener('click',e=>act(async()=>{
 if(cardN>2)return;
 const add=e.currentTarget||$('#stc-add'),mas=$('#stc-mas'),n=++cardN;add.disabled=true;saveCard();say('');
 try{
  if(!reduced()){mas.classList.add('is-joy');await pause(240)}
  drawFront(n);
  await pause(reduced()?400:260); // и без анимации двойное нажатие ставит один штамп
  if(n<3){seat(n);if(!reduced())await pause(280)}
  mas.classList.remove('is-joy');
  if(n===3){await turn(true);focusTo('#stc-done')}
 }finally{add.disabled=false}
 if(n<3)focusTo('#stc-add');
 say(LEFT[n]);
}));
const undo=()=>act(async()=>{
 if(!cardN)return;
 const was=cardN--;cardPick=null;saveCard();drawFront(cardN);seat(cardN);
 if(was===3){await turn(false);drawPick()}
 focusTo(cardN?'#stc-undo':'#stc-add');say('Штамп убран. '+LEFT[cardN]);
});
$('#stc-undo').addEventListener('click',undo);$('#stc-undo3').addEventListener('click',undo);
$('#stc-gifts').addEventListener('click',e=>{
 const b=e.target.closest('.stc__g');if(!b||cardBusy)return;
 if(+b.dataset.n!==cardPick){cardPick=+b.dataset.n;saveCard();drawPick();say($('#stc-pick').textContent)}
 if(b.getBoundingClientRect().bottom<innerHeight)$('#copy-gift').scrollIntoView({block:'nearest',behavior:reduced()?'auto':'smooth'});
});
$('#stc-new').addEventListener('click',()=>{if(!cardBusy){askNew(true);focusTo('#stc-no')}});
$('#stc-no').addEventListener('click',()=>{askNew(false);focusTo('#stc-new')});
$('#stc-yes').addEventListener('click',()=>act(async()=>{
 cardN=0;cardPick=null;saveCard();drawFront(0);seat(0);await turn(false);askNew(false);drawPick();focusTo('#stc-add');say('Новая карта. '+LEFT[0]);
}));
$('#copy-gift').addEventListener('click',async()=>{
 const m=$('#gift-message'),s=$('#copy-status');
 try{await navigator.clipboard.writeText(m.textContent);m.hidden=true;s.textContent='Скопировано! Вставьте текст в чат заказа на Playerok';
  const j=$('#stc-joy');j.classList.remove('is-joy');void j.offsetWidth;j.classList.add('is-joy')}
 catch{m.hidden=false;s.textContent='Не получилось скопировать. Выделите текст ниже и скопируйте его:';
  const r=document.createRange();r.selectNodeContents(m);const g=getSelection();g.removeAllRanges();g.addRange(r);m.scrollIntoView({block:'nearest'})}
 say(s.textContent);
});
drawFront(cardN);seat(cardN);drawPick();side(cardN===3);

/* load */
async function load(first){
 try{
  const r=await fetch('catalog.json',{cache:'no-cache'});if(!r.ok)throw Error(r.status);
  const text=await r.text();lastFetch=Date.now();
  if(data&&text===rawText)return; // каталог не изменился — ничего не перерисовываем
  const raw=JSON.parse(text);if(![raw.sections,raw.categories,raw.products].every(Array.isArray))throw Error('format');
  data=prepare(raw);rawText=text;gen++;
  renderHome();
  if(first){el.groups.classList.add('fade-in');route();if(window.scrollY<10)restore()}
  else if(view==='section'){if(data.secById.has(st.section))renderSection();else location.hash='#/'}
  if(!first&&sheetOn)route(); // открытое окно получает новую цену и ссылку
 }catch{
  if(data)return;
  $('#first').hidden=$('#hits').hidden=true; // без каталога заготовки карточек не нужны: сразу видно сообщение и «Повторить»
  el.groups.innerHTML='<div class="notice" role="alert"><p>Не удалось загрузить каталог. Проверьте соединение и попробуйте ещё раз.</p><button class="linkbtn" type="button" id="retry">Повторить</button></div>';
  $('#retry').addEventListener('click',async e=>{e.target.disabled=true;e.target.textContent='Загружаем…';await load(true);$('#retry')?.focus()});
 }
}
document.addEventListener('touchstart',()=>{},{passive:true}); // iPhone показывает нажатие (:active) только при таком обработчике
window.addEventListener('focus',()=>{if(data&&Date.now()-lastFetch>60000)load(false)});
// страницу перезагрузили во время поиска: запрос и место остаются
if(entry()&&/^(#\/)?$/.test(location.hash)&&qs[key]){st.q=qs[key];el.search.value=st.q}
route();load(true);
})();
