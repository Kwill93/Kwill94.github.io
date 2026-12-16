/* Anne-Grey Flowers concept: shared behaviour. Each block runs only on pages that have its elements. */
const $=s=>document.querySelector(s);
const img=n=>'assets/img/'+n+'.jpg';
const still=matchMedia('(prefers-reduced-motion:reduce)').matches;

/* header + menu */
const hdr=$('#hdr'),nav=$('#nav'),mb=$('#menuBtn');
const onScroll=()=>hdr.classList.toggle('solid',scrollY>40);addEventListener('scroll',onScroll,{passive:true});onScroll();
const setMenu=o=>{nav.classList.toggle('open',o);mb.setAttribute('aria-expanded',o);mb.setAttribute('aria-label',o?'Close menu':'Open menu');document.documentElement.classList.toggle('menu-open',o)};
mb.onclick=()=>setMenu(!nav.classList.contains('open'));
nav.addEventListener('click',e=>{if(e.target.closest('a'))setMenu(false)});
addEventListener('keydown',e=>{if(e.key=='Escape'&&nav.classList.contains('open')){setMenu(false);mb.focus()}});
matchMedia('(min-width:901px)').addEventListener('change',e=>{if(e.matches)setMenu(false)});

/* reveal on scroll */
const io=new IntersectionObserver(es=>es.forEach(e=>{if(e.isIntersecting){e.target.classList.add('in');io.unobserve(e.target)}}),{threshold:.12});
document.querySelectorAll('.reveal').forEach((el,i)=>{el.style.transitionDelay=(i%4)*90+'ms';io.observe(el)});

/* collections */
if($('#swatches')){
const PAL=[
 {n:'Candlelit Romance',c:['#7b1f2b','#c98aa0','#f1e3d6'],i:'w2',d:'Moody and intimate: blush and wine blooms, taper candles and a lush sweetheart garland.',b:['Garden roses','Dahlias','Sweet pea','Ranunculus','Trailing vines']},
 {n:'Blush & Ivory',c:['#f4ddd5','#fbf3ea','#d9a79c'],i:'g10',d:'Soft and timeless: peachy garden roses, creamy blooms and trailing greenery.',b:['Garden roses','Ranunculus','Spray roses','Sweet pea','Jasmine vine']},
 {n:'Garden White',c:['#ffffff','#e7ead9','#b9c2a3'],i:'g18',d:'Airy and elegant: cloud-like whites layered with the fresh greens of the estate.',b:['Lisianthus','Garden roses','Spirea','Hellebore','Clematis']},
 {n:'Golden Spring',c:['#f1d36b','#fbf2d4','#ffffff'],i:'g22',d:'Bright and joyful: buttery yellows, flowering branches and the first blooms of the season.',b:['Forsythia','Narcissus','Tulips','Spirea','Garden roses']},
 {n:'Dusty Mauve',c:['#c7a1a0','#e9d6cf','#9aa48d'],i:'g20',d:'Muted and editorial: café-au-lait tones softened by whites and sage.',b:['Café au lait dahlias','Quicksand roses','Lisianthus','Eucalyptus','Ranunculus']}
];
const sw=$('#swatches'),pc=$('#palCopy'),pi=$('#palImg');
pi.innerHTML=PAL.map(p=>`<img src="${img(p.i)}" alt="${p.n} wedding florals">`).join('');
sw.innerHTML=PAL.map((p,k)=>`<button class="sw" aria-pressed="false" data-k="${k}"><i>${p.c.map(c=>`<b style="background:${c}"></b>`).join('')}</i><span>${String(k+1).padStart(2,'0')} · ${p.n}</span></button>`).join('');
const pick=k=>{const p=PAL[k];sw.querySelectorAll('.sw').forEach((b,j)=>b.setAttribute('aria-pressed',j==k));
 pi.querySelectorAll('img').forEach((m,j)=>m.classList.toggle('on',j==k));
 pc.style.opacity=0;setTimeout(()=>{pc.innerHTML=`<h3>${p.n}</h3><p>${p.d}</p><p class="blooms">${p.b.join(' · ')}</p>`;pc.style.opacity=1},200)};
sw.onclick=e=>{const b=e.target.closest('.sw');if(b)pick(+b.dataset.k)};pick(0);
}

/* editorials + lightbox */
if($('#eds')){
const ST=[
 {t:'Samantha + Neil',v:'Lucas Oil Estate · Carmel, Indiana',p:'Photography by Tessa Robbins',imgs:['g01','g02','g03','g04','g05']},
 {t:'Mary Rose + James',v:'Sycamore Hills Golf Club · Fort Wayne',p:'Photography by Stacey Harting',imgs:['g06','g07','g08','g09','g10','g11']},
 {t:'Emily + Brandon',v:'Mavris Arts & Event Center · Indianapolis',p:'Photography by Anna Clark',imgs:['g12','g13','g14','g15','g16','g17']},
 {t:'Garden Editorial',v:'Black Iris Estate + Anne-Grey Farm',p:'Photography by Katlyn Marie & Stacey Harting',imgs:['g18','g19','g20','g21','g22','g23']}
];
const pickThumbs=[[0,2,4],[1,3,5],[2,3,5],[0,3,5]];
$('#eds').innerHTML=ST.map((s,k)=>`<article class="ed reveal"><div><span class="n">${String(k+1).padStart(2,'0')}</span><h3>${s.t}</h3><small>${s.v}</small><small>${s.p}</small><button class="btn" data-k="${k}" data-q="0">View the editorial</button></div><div class="thumbs">${pickThumbs[k].map(q=>`<button data-k="${k}" data-q="${q}" aria-label="Open photo ${q+1} of ${s.t}"><img src="${img(s.imgs[q])}" alt="" loading="lazy"></button>`).join('')}</div></article>`).join('');
const lb=$('#lb'),li=$('#lbImg'),lt=$('#lbThumbs');let cur,ix,last;
const show=j=>{ix=(j+cur.imgs.length)%cur.imgs.length;li.src=img(cur.imgs[ix]);li.alt=`${cur.t}, photo ${ix+1} of ${cur.imgs.length}`;lt.querySelectorAll('img').forEach((m,q)=>m.classList.toggle('on',q==ix))};
const open=(k,q)=>{last=document.activeElement;cur=ST[k];$('#lbTitle').textContent=cur.t;$('#lbSub').textContent=cur.v+' · '+cur.p;
 lt.innerHTML=cur.imgs.map((n,q)=>`<img src="${img(n)}" alt="" data-q="${q}">`).join('');show(q);lb.classList.add('open');document.body.style.overflow='hidden';$('#lbClose').focus()};
const close=()=>{lb.classList.remove('open');document.body.style.overflow='';last&&last.focus()};
$('#eds').onclick=e=>{const b=e.target.closest('[data-k]');if(b)open(+b.dataset.k,+b.dataset.q)};
$('#lbClose').onclick=close;$('#lbPrev').onclick=()=>show(ix-1);$('#lbNext').onclick=()=>show(ix+1);
lt.onclick=e=>{if(e.target.dataset.q)show(+e.target.dataset.q)};
lb.onclick=e=>{if(e.target===lb||e.target.classList.contains('lb-stage'))close()};
addEventListener('keydown',e=>{if(!lb.classList.contains('open'))return;if(e.key=='Escape')close();if(e.key=='ArrowLeft')show(ix-1);if(e.key=='ArrowRight')show(ix+1)});
}

/* love notes (verbatim from the current site) */
if($('#quotes')){
const Q=[
 ['Patti is truly [an] artist, and made my vision come to life!','Mallory Trumball'],
 ['One of the best decisions we made regarding our wedding. I never doubted the process and Patti created everything I imagined and more!','Samantha Morgan'],
 ['She came up with a floral design that fit my aesthetic perfectly and far surpassed even my daydreams of what my wedding flowers might look like.','Lauren Frantz'],
 ['She made our wedding come to life with the most upscale florals - everything she did was well thought out, beautiful and artistic.','Katy Hopping'],
 ['Patti creates some of the most beautiful arrangements I have ever seen!','Alexa Witulski']
];
$('#quotes').innerHTML=Q.map(([t,n])=>`<blockquote class="q"><p>“${t}”</p><cite>${n}</cite></blockquote>`).join('');
$('#dots').innerHTML=Q.map((_,k)=>`<button role="tab" aria-label="Review ${k+1}"></button>`).join('');
const qs=document.querySelectorAll('.q'),ds=document.querySelectorAll('#dots button');let qi=0,qt;
const showQ=k=>{qi=k;qs.forEach((q,j)=>q.classList.toggle('on',j==k));ds.forEach((d,j)=>d.setAttribute('aria-current',j==k))};
const auto=()=>{clearInterval(qt);if(!still)qt=setInterval(()=>showQ((qi+1)%Q.length),7000)};
ds.forEach((d,k)=>d.onclick=()=>{showQ(k);auto()});showQ(0);auto();
}

/* demo form */
if($('#form')){
$('#form').onsubmit=e=>{e.preventDefault();const f=e.target;const n=$('#f-names'),m=$('#f-email');
 if(!n.value.trim()){n.focus();return}if(!/^\S+@\S+\.\S+$/.test(m.value)){m.focus();return}
 f.classList.add('sent');f.scrollIntoView({behavior:'smooth',block:'center'})};
}
