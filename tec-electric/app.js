{
const MAIL='teceletricllc@outlook.com', $=id=>document.getElementById(id);
let lang='en', picked=1;
const t=o=>o[lang];

const UI={
  now:{en:'Call now',es:'Llame ahora'}, soon:{en:'Call soon',es:'Llame pronto'}, plan:{en:'Plan a visit',es:'Planee una visita'},
  doIt:{en:'Do this first',es:'Haga esto primero'}, ready:{en:'Have this ready',es:'Tenga esto listo'},
  why:{en:'What it could be',es:'Qué podría ser'}, good:{en:'Good to know',es:'Bueno saberlo'},
  late:{en:'Evening or weekend? Call anyway. We take after-hours calls.',es:'¿De noche o en fin de semana? Llame igual. Atendemos fuera de horario.'},
  call:{en:'Call (317) 737-4677',es:'Llamar (317) 737-4677'}, write:{en:'Write to TEC',es:'Escribir a TEC'},
  other:{en:'Something else',es:'Otra cosa'}
};

// Index 0 is the main breaker. u = urgency: now, soon or plan.
const P=[
{u:'now',n:{en:'Burning smell, sparks or smoke',es:'Olor a quemado, chispas o humo'},
 d:{en:['Flames or smoke? Get everyone out and call 911 from outside.','No flames, and the panel is safe to reach? Turn off the main breaker.','Don’t touch the scorched spot, and never use water on it.','Leave the power off until an electrician has looked.'],
    es:['¿Llamas o humo? Saque a todos y llame al 911 desde afuera.','¿Sin llamas y puede llegar al panel sin peligro? Apague el interruptor principal.','No toque la parte quemada y nunca le eche agua.','Deje la luz apagada hasta que la revise un electricista.']},
 w:{en:'A loose or overheated connection, a damaged wire, or a failing device.',es:'Una conexión floja o recalentada, un cable dañado o un aparato que está fallando.'}},
{u:'soon',n:{en:'Breaker keeps tripping',es:'El interruptor se dispara'},
 d:{en:['Unplug everything on that circuit.','Push the handle firmly to off, then back to on. Once only.','If it holds, plug things back in one at a time.','If it trips with nothing plugged in, leave it off and call.'],
    es:['Desconecte todo lo de ese circuito.','Empuje la palanca hasta apagado y luego a encendido. Solo una vez.','Si aguanta, conecte las cosas una por una.','Si se dispara sin nada conectado, déjelo apagado y llame.']},
 w:{en:'Too much on one circuit, a faulty appliance, a short, or a worn breaker. The circuit check below can help you tell.',es:'Demasiado en un circuito, un aparato dañado, un corto o un interruptor gastado. La prueba de circuito más abajo le ayuda a saber.'}},
{u:'soon',n:{en:'Lights flicker or dim',es:'Las luces parpadean'},
 d:{en:['Just one light? Turn it off, let it cool, and try a new bulb.','Notice whether it happens when a big appliance starts.','Lights all over the house getting brighter and dimmer? Unplug electronics, then call your power company and us right away.'],
    es:['¿Solo una luz? Apáguela, deje que se enfríe y pruebe otro foco.','Fíjese si pasa cuando arranca un aparato grande.','¿Las luces de toda la casa suben y bajan? Desconecte los aparatos y llame de inmediato a su compañía de luz y a nosotros.']},
 w:{en:'A loose bulb, a dimmer that doesn’t match, or a loose connection in the circuit or the service.',es:'Un foco flojo, un atenuador que no es compatible, o una conexión floja en el circuito o la acometida.'}},
{u:'now',n:{en:'Outlet is warm or buzzing',es:'Enchufe caliente o zumba'},
 d:{en:['Stop using it. Unplug what you can without touching anything hot.','Turn off the breaker for that outlet.','Keep it off, even if it cools down.','Smoke or scorch marks? Flip the red breaker.'],
    es:['Deje de usarlo. Desconecte lo que pueda sin tocar nada caliente.','Apague el interruptor de ese enchufe.','Déjelo apagado aunque se enfríe.','¿Humo o marcas de quemado? Mueva el interruptor rojo.']},
 w:{en:'A loose wire, a worn outlet, or more load than it can handle.',es:'Un cable flojo, un enchufe gastado o más carga de la que aguanta.'}},
{u:'soon',n:{en:'Part of a room has no power',es:'Parte del cuarto sin luz'},
 d:{en:['Look for a breaker handle sitting between on and off.','Press reset on GFCI outlets in the bathrooms, kitchen, garage and outside.','Try the wall switches. Some control an outlet.','Whole street dark? Call your power company.'],
    es:['Busque un interruptor con la palanca a la mitad.','Presione “reset” en los enchufes GFCI de baños, cocina, garaje y exterior.','Pruebe los apagadores. Algunos controlan un enchufe.','¿Toda la calle sin luz? Llame a su compañía de luz.']},
 w:{en:'A tripped breaker or GFCI, or a connection that has come loose along the circuit.',es:'Un interruptor o GFCI disparado, o una conexión que se soltó en el circuito.'}},
{u:'soon',n:{en:'GFCI outlet won’t reset',es:'El GFCI no se restablece'},
 d:{en:['Unplug everything it protects, including outlets nearby.','If it’s wet, leave it alone and turn off its breaker.','Dry? Make sure its breaker is on, then press reset firmly.','Still won’t set? Don’t bypass it. It may be doing its job.'],
    es:['Desconecte todo lo que protege, también en enchufes cercanos.','Si está mojado, no lo toque y apague su interruptor.','¿Está seco? Verifique que su interruptor esté encendido y presione “reset”.','¿Sigue igual? No lo evite. Quizá está haciendo su trabajo.']},
 w:{en:'Moisture, a faulty appliance, a wiring fault, or an outlet at the end of its life.',es:'Humedad, un aparato dañado, una falla en el cableado o un enchufe que ya cumplió su vida útil.'}},
{u:'now',n:{en:'Something gave me a shock',es:'Algo me dio un toque'},
 d:{en:['Chest pain, a burn, trouble breathing or a collapse? Call 911.','Don’t touch it again, and keep kids and pets away.','Turn off the breaker for that area.','If it was near a pool, tub or wet floor, stay out of the water.'],
    es:['¿Dolor de pecho, quemadura, dificultad para respirar o desmayo? Llame al 911.','No lo toque otra vez y aleje a niños y mascotas.','Apague el interruptor de esa zona.','Si fue cerca de una alberca, tina o piso mojado, no entre al agua.']},
 w:{en:'A missing ground, a damaged cord, or metal that has become live.',es:'Falta de tierra, un cordón dañado o una parte de metal con corriente.'}},
{u:'plan',n:{en:'My panel is old or full',es:'Mi panel es viejo o está lleno'},
 d:{en:['Open the door and photograph the breakers and the label inside it.','Leave the metal cover on. Parts behind it stay live.','List anything big you plan to add, like a hot tub or an EV.'],
    es:['Abra la puerta y tome foto de los interruptores y de la etiqueta.','Deje puesta la tapa de metal. Detrás hay partes con corriente.','Anote lo grande que piensa agregar, como un jacuzzi o un auto eléctrico.']},
 w:{en:'Rust, heat or buzzing at the panel shouldn’t wait. Call about those now.',es:'Óxido, calor o zumbido en el panel no deben esperar. Llame ahora.'}},
{u:'plan',n:{en:'I want an EV charger',es:'Quiero un cargador para auto'},
 d:{en:['The make and model of your car, and of the charger if you have one.','A photo of your panel with its door open.','Rough distance from the panel to where you park.'],
    es:['Marca y modelo de su auto, y del cargador si ya lo tiene.','Una foto de su panel con la puerta abierta.','Distancia aproximada del panel a donde se estaciona.']},
 w:{en:'Many homes can add one without a new panel. A load calculation settles it.',es:'Muchas casas pueden agregarlo sin cambiar el panel. Un cálculo de carga lo confirma.'}},
{u:'plan',n:{en:'I need lights or outlets',es:'Necesito luces o enchufes'},
 d:{en:['Mark the spots on the wall or ceiling with painter’s tape.','Take a photo of each one from across the room.','Say what you’ll plug in, so the circuit is sized for it.'],
    es:['Marque los lugares en la pared o el techo con cinta.','Tome una foto de cada uno desde el otro lado del cuarto.','Diga qué va a conectar, para calcular bien el circuito.']},
 w:{en:'Group several small jobs together. One visit is easier than three.',es:'Junte varios trabajos pequeños. Una visita es más fácil que tres.'}},
{u:'plan',n:{en:'I’m building or remodeling',es:'Estoy construyendo'},
 d:{en:['Plans or a sketch, even a rough one.','Your target dates for rough-in and finish.','The address and the best contact on site.'],
    es:['Planos o un dibujo, aunque sea sencillo.','Sus fechas para la instalación inicial y el acabado.','La dirección y el mejor contacto en la obra.']},
 w:{en:'Bring your electrician in before the walls close. Changes are simplest then.',es:'Llame a su electricista antes de cerrar las paredes. Es cuando los cambios son más fáciles.'}}
];

const A=[ // typical watts at 120 V
[{en:'Space heater',es:'Calentador portátil'},1500,1],[{en:'TV',es:'Televisor'},120,1],[{en:'Hair dryer',es:'Secadora de pelo'},1800],[{en:'Microwave',es:'Microondas'},1200],
[{en:'Air fryer',es:'Freidora de aire'},1500],[{en:'Coffee maker',es:'Cafetera'},900],[{en:'Toaster',es:'Tostador'},1000],[{en:'Vacuum',es:'Aspiradora'},1000],
[{en:'Window AC',es:'Aire de ventana'},900],[{en:'Laptop',es:'Computadora portátil'},65]];
const on=new Set(A.flatMap((a,i)=>a[2]?[i]:[]));

const drawBreakers=()=>{$('breakers').innerHTML=P.map((p,i)=>`<button type="button" class="brk ${i?(i%2?'':'r'):'main'}" data-i="${i}" aria-pressed="${i===picked}"><span class="lab">${t(p.n)}</span><span class="slot" aria-hidden="true"><i></i></span></button>`).join('')};
const drawCard=()=>{const p=P[picked],plan=p.u==='plan';
  $('card').innerHTML=`<h2>${t(p.n)}</h2><span class="urg ${p.u}">${t(UI[p.u])}</span>
  <div><h3>${t(plan?UI.ready:UI.doIt)}</h3>${plan?'<ul>':'<ol>'}${t(p.d).map(x=>`<li>${x}</li>`).join('')}${plan?'</ul>':'</ol>'}</div>
  <div><h3>${t(plan?UI.good:UI.why)}</h3><p>${t(p.w)}</p></div>${p.u==='now'?`<p><strong>${t(UI.late)}</strong></p>`:''}
  <div class="acts"><a class="btn" href="tel:+13177374677">${t(UI.call)}</a><a class="btn alt" href="#ask" data-write>${t(UI.write)}</a></div>`};
const drawTopics=keep=>{$('f-topic').innerHTML=P.map((p,i)=>`<option value="${i}">${t(p.n)}</option>`).join('')+`<option value="x">${t(UI.other)}</option>`;$('f-topic').value=keep};
const drawThings=()=>{$('things').innerHTML=A.map((a,i)=>`<button type="button" class="thing" data-i="${i}" aria-pressed="${on.has(i)}"><span class="rock" aria-hidden="true"></span><span>${t(a[0])}<small>${a[1].toLocaleString('en-US')} W</small></span></button>`).join('')};
const drawLoad=()=>{
  const amps=+document.querySelector('[name=amps]:checked').value, w=[...on].reduce((s,i)=>s+A[i][1],0), a=w/120, r=a/amps, es=lang==='es';
  $('fill').style.width=Math.min(100,r*100)+'%'; $('meter').classList.toggle('over',r>1);
  $('reading').textContent=a.toFixed(1)+' amps'; $('watts').textContent=es?`de ${amps} disponibles`:`of ${amps} available`;
  $('verdict').textContent=!w?(es?'Nada encendido. Elija lo que usa.':'Nothing is on. Switch on what you use.')
    :r>1?(es?'Se dispara. Pase algo a otro circuito, o pregúntenos por uno nuevo.':'That trips it. Move something to another circuit, or ask us about adding one.')
    :r>.8?(es?'Muy cerca del límite. Aguanta un rato, pero no por horas.':'Close to the limit. Fine for a short while, not for hours.')
    :(es?'Todo bien. Este circuito tiene espacio.':'You’re fine. This circuit has room to spare.');
};

const press=(box,test)=>box.querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed',test(+b.dataset.i)));
$('breakers').addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;
  picked=+b.dataset.i;press($('breakers'),i=>i===picked);drawCard();
  if(matchMedia('(max-width:900px)').matches)$('card').scrollIntoView({block:'start'});});
$('card').addEventListener('click',e=>{if(e.target.closest('[data-write]'))$('f-topic').value=picked});
$('things').addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;const i=+b.dataset.i;on.has(i)?on.delete(i):on.add(i);press($('things'),x=>on.has(x));drawLoad()});
document.querySelectorAll('[name=amps]').forEach(r=>r.addEventListener('change',drawLoad));

$('form').addEventListener('submit',e=>{e.preventDefault();
  const es=lang==='es', topic=$('f-topic').selectedOptions[0].text, name=$('f-name').value.trim();
  const rows=[[es?'Nombre':'Name',name],[es?'Teléfono':'Phone',$('f-phone').value.trim()],[es?'Lugar':'Place',$('f-place').value],[es?'Necesito':'Need',topic],[es?'Detalles':'Details',$('f-more').value.trim()||'-']];
  $('sent').textContent=es?`Su correo debería abrirse con el mensaje listo. Aún no se ha enviado. ¿No se abrió? Escriba a ${MAIL} o llame al (317) 737-4677.`:`Your email should open with the message ready. It isn’t sent until you send it. Nothing opened? Write to ${MAIL} or call (317) 737-4677.`;
  location.href=`mailto:${MAIL}?subject=${encodeURIComponent(topic+' - '+name)}&body=${encodeURIComponent(rows.map(r=>r.join(': ')).join('\r\n'))}`;
});

// English lives in the HTML; Spanish sits beside it in data-es attributes.
const swaps=[['data-es','textContent'],['data-es-alt','alt'],['data-es-ph','placeholder'],['data-es-label','ariaLabel']]
  .flatMap(([attr,prop])=>[...document.querySelectorAll(`[${attr}]`)].map(el=>({el,prop,en:el[prop],es:el.getAttribute(attr)})));
const setLang=l=>{lang=l;document.documentElement.lang=l;const place=$('f-place').selectedIndex, keep=$('f-topic').value||'1';
  swaps.forEach(s=>s.el[s.prop]=s[l]);$('f-place').selectedIndex=place;$('sent').textContent='';
  $('lang').textContent=l==='en'?'Español':'English';$('lang').lang=l==='en'?'es':'en';
  drawBreakers();drawCard();drawTopics(keep);drawThings();drawLoad();try{localStorage.setItem('tec-lang',l)}catch{}};
$('lang').addEventListener('click',()=>setLang(lang==='en'?'es':'en'));
let saved;try{saved=localStorage.getItem('tec-lang')}catch{}
setLang(saved==='es'?'es':'en');
}
