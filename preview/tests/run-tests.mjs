/* اختبارات مساعد المذاكرة 0.2
   بتشغّل الصفحة في كروم وبتتحقق من سلوك التطبيق نفسه.
   التشغيل:  node preview/tests/run-tests.mjs        (محتاج كروم، ومسار CHROME اختياري) */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';

const HERE = path.dirname(new URL(import.meta.url).pathname);
const ROOT = path.resolve(HERE, '../..');
const CHROME = process.env.CHROME || ['/opt/google/chrome/chrome', '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find(p => fs.existsSync(p));
const PORT = 8901, HTTP = 8900;
const sleep = ms => new Promise(r => setTimeout(r, ms));
let fails = 0, passes = 0;
const ok = (name, cond, extra) => {
  if (cond) { passes++; console.log('PASS  ' + name); }
  else { fails++; console.log('FAIL  ' + name + (extra !== undefined ? '  :: ' + JSON.stringify(extra) : '')); }
};
const section = t => console.log('\n== ' + t);

function serve() {
  const server = http.createServer((req, res) => {
    const f = path.join(ROOT, decodeURIComponent(req.url.split('?')[0]));
    fs.readFile(f, (e, buf) => {
      if (e) { res.writeHead(404); res.end('no'); return; }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(buf);
    });
  });
  return new Promise(r => server.listen(HTTP, '127.0.0.1', () => r(server)));
}

async function open(profile) {
  fs.rmSync(profile, { recursive: true, force: true });
  const proc = spawn(CHROME, ['--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars',
    '--remote-debugging-port=' + PORT, '--user-data-dir=' + profile, '--window-size=412,900', 'about:blank'], { stdio: 'ignore' });
  for (let i = 0; i < 200; i++) { try { const r = await fetch(`http://127.0.0.1:${PORT}/json/list`); if (r.ok) break; } catch (e) {} await sleep(100); }
  const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
  const page = list.find(t => t.type === 'page');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let id = 0; const pending = new Map(); const errors = [];
  ws.onmessage = ev => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); return; }
    if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
    if (m.method === 'Page.javascriptDialogOpening') send('Page.handleJavaScriptDialog', { accept: true });
  };
  const send = (method, params = {}) => new Promise((res, rej) => {
    const my = ++id; pending.set(my, m => m.error ? rej(new Error(method + ' ' + JSON.stringify(m.error))) : res(m.result));
    ws.send(JSON.stringify({ id: my, method, params }));
  });
  await send('Page.enable'); await send('Runtime.enable');
  const ev = async expr => {
    const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error('page error: ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text) + '  in: ' + expr.slice(0, 90));
    return r.result.value;
  };
  const go = async () => {
    await send('Page.navigate', { url: `http://127.0.0.1:${HTTP}/preview/study-planner.html` });
    for (let i = 0; i < 60; i++) {
      const r = await send('Runtime.evaluate', { expression: "!!document.querySelector('[data-act]') || !!document.querySelector('[data-draft]')", returnByValue: true });
      if (r.result && r.result.value) { await sleep(150); return; }
      await sleep(100);
    }
  };
  /* استنى إطارين مرسومين بعد الضغط بدل نوم ثابت، وبعدهم أرضية صغيرة */
  const frame = () => ev('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))');
  const click = async sel => { await ev(`(()=>{const e=document.querySelector(${JSON.stringify(sel)});if(!e)throw new Error('missing '+${JSON.stringify(sel)});e.click();return true})()`); await frame(); await sleep(60); };
  const kill = async () => { ws.close(); proc.kill('SIGKILL');
    for (let i = 0; i < 100 && proc.exitCode === null && proc.signalCode === null; i++) await sleep(20); };
  return { ev, go, click, kill, errors, proc };
}

const TODAY = (() => { const d = new Date(), p = n => String(n).padStart(2, '0'); return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()); })();
const plus = n => { const d = new Date(); d.setDate(d.getDate() + n); const p = x => String(x).padStart(2, '0'); return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()); };

/* نسخة أبسط وأوضح من الإعداد */
const setupSubjects = async (c, subjects, cap, sess) => {
  await c.ev(`(()=>{
    const add=()=>document.querySelector('[data-act="add-subject"]').click();
    const set=(attr,i,v)=>{const els=document.querySelectorAll('[data-draft="'+attr+'"]');els[i].value=v;};
    set('name',0,${JSON.stringify(subjects[0].name)});set('exam',0,${JSON.stringify(subjects[0].exam)});set('total',0,'${subjects[0].total}');
    return true;})()`);
  for (let i = 1; i < subjects.length; i++) {
    await c.click('[data-act="add-subject"]');
    await c.ev(`(()=>{const set=(attr,i,v)=>{document.querySelectorAll('[data-draft="'+attr+'"]')[i].value=v;};
      set('name',${i},${JSON.stringify(subjects[i].name)});set('exam',${i},${JSON.stringify(subjects[i].exam)});set('total',${i},'${subjects[i].total}');return true;})()`);
  }
  await c.ev(`(()=>{document.getElementById('capH').value='${Math.floor(cap / 60)}';document.getElementById('capM').value='${cap % 60}';document.getElementById('sess').value='${sess}';return true;})()`);
  await c.click('[data-act="save-setup"]');
};

const toSplit = async (c) => {
  const v = await c.ev(`window.__sp.state().settings.view`);
  if (v !== 'split') { await c.click('[data-act="toggle-view"]'); }
};
const openCell = async (c) => {
  const pick = `(()=>{const cells=[...document.querySelectorAll('[data-act="cell"]')].filter(x=>x.className.indexOf('st-done')<0);return cells.length})()`;
  if ((await c.ev(pick)) === 0) {
    await c.ev(`(()=>{const b=document.querySelector('[data-act="back"]');if(b){b.click();return true}
      const m=document.querySelector('[data-act="menu"]');if(m){m.click();return true}return false})()`);
    await sleep(300);
    await c.ev(`(()=>{const n=document.querySelector('[data-act="nav"][data-screen="home"]');if(n){n.click();return true}return false})()`);
    await sleep(300);
  }
  await c.ev(`(()=>{const cells=[...document.querySelectorAll('[data-act="cell"]')].filter(x=>x.className.indexOf('st-done')<0);if(!cells.length)throw new Error('no open cell');cells[0].click();return true})()`);
  await sleep(250);
};
const advance = (c, minutes) => c.ev(`(()=>{window.__real=window.__real||Date.now;window.__shift=(window.__shift||0)+${minutes}*60000;Date.now=()=>window.__real()+window.__shift;return true;})()`);

(async () => {
  if (!CHROME) { console.log('كروم مش موجود، حدد CHROME'); process.exit(2); }
  const server = await serve();

  /* ===== ١) اختبار القبول: ١٥ دقيقة جزئي، قفل بالقوة، فتح، ٣٠ دقيقة فاضلة، العدّاد صفر ===== */
  section('اختبار القبول: جزئي ١٥ من ٤٥ ثم قفل بالقوة');
  let c = await open('/tmp/sp-test-a');
  await c.go();
  await setupSubjects(c, [{ name: 'رياضة ٢', exam: plus(6), total: 12 }], 180, 45);
  const home = await c.ev(`document.getElementById('app').innerText`);
  ok('العرض الافتراضي مضغوط: ٧ أعمدة', (await c.ev(`document.querySelectorAll('.ccol').length`)) === 7);
  ok('المضغوط من غير تمرير أفقي', (await c.ev(`document.documentElement.scrollWidth <= window.innerWidth + 1`)) === true);
  ok('المضغوط فيه سطر فاضل لكل يوم', (await c.ev(`document.querySelectorAll('.cleft').length`)) === 7);
  ok('شريط دلوقتي موجود', (await c.ev(`!!document.querySelector('[data-act="now-continue"]') && !!document.querySelector('[data-act="now-resched"]')`)) === true);
  ok('سطر فاضل النهارده بالساعات', /متاح النهارده/.test(home) && /٣ ساعات/.test(home), home.slice(0, 160));
  await toSplit(c);
  await openCell(c);
  await c.click('[data-act="start"]');
  await advance(c, 15);
  await sleep(1100);
  const timer = await c.ev(`document.getElementById('timer').innerText`);
  ok('المؤقّت بيقول ٣٠:٠٠ فاضل بعد ١٥ دقيقة', /^29:5\d$|^30:00$/.test(timer), timer);
  await c.click('[data-act="partial"]');
  const afterPartial = await c.ev(`JSON.stringify(window.__sp.state().sessions.map(s=>({min:s.minutes,acc:s.accMin,closed:s.closed,carry:!!s.carry})))`);
  const carry = JSON.parse(afterPartial).filter(s => s.carry && !s.closed);
  ok('الجزئي بيرجّع ٣٠ دقيقة للخطة كقطعة لوحدها', carry.length === 1 && carry[0].min === 30, afterPartial);
  const counter0 = await c.ev(`window.__sp.state().subjects.map(s=>s.postpone.count).join(',')`);
  ok('العدّاد صفر بعد الجزئي', counter0 === '0', counter0);
  await sleep(3500);            /* نخلي التخزين ينزل على القرص */
  await c.kill();
  await sleep(150);
  c = await open2('/tmp/sp-test-a');
  await c.go();
  const reopen = await c.ev(`document.getElementById('app').innerText`);
  const st = JSON.parse(await c.ev(`JSON.stringify(window.__sp.state().sessions.filter(s=>!s.closed).map(s=>({min:s.minutes,acc:s.accMin,carry:!!s.carry})))`));
  ok('بعد الفتح: الخطة شايلة ٣٠ دقيقة لسه مطلوبة', st.filter(s => s.carry).reduce((a, s) => a + s.min, 0) === 30, st);
  ok('بعد الفتح: الخلية بتبين ٣٠ دقيقة لسه مطلوبة', /باقي جلسة · ٣٠|باقي · ٣٠|٣٠ من ٤٥/.test(reopen), reopen.slice(0, 220));
  ok('بعد الفتح: العدّاد صفر', (await c.ev(`window.__sp.state().subjects.map(s=>s.postpone.count).join(',')`)) === '0');
  ok('مفيش أخطاء في الصفحة', c.errors.length === 0, c.errors.slice(0, 3));
  await c.kill();

  /* ===== ٢) خلطة ٩٠ دقيقة: ٤٥ + ٣٠ باقي جزئي + ١٥ بداية ===== */
  section('خلطة ٩٠ دقيقة: ٤٥ + ٣٠ + ١٥');
  c = await open('/tmp/sp-test-b');
  await c.go();
  await setupSubjects(c, [{ name: 'فيزيا', exam: plus(6), total: 12 }], 180, 45);
  await toSplit(c);
  await openCell(c);
  await c.click('[data-act="start"]');
  await advance(c, 45);
  await c.click('[data-act="done"]');
  const left1 = await c.ev(`JSON.stringify(window.__sp.leftToday())`);
  ok('بعد ٤٥ دقيقة: فاضل ١٣٥ دقيقة', JSON.parse(left1).minutes === 135, left1);
  await openCell(c);
  await c.click('[data-act="start"]');
  await advance(c, 15);
  await c.click('[data-act="partial"]');
  const mix = JSON.parse(await c.ev(`JSON.stringify(window.__sp.state().sessions.filter(s=>!s.closed).map(s=>({min:s.minutes,carry:!!s.carry,day:s.day})))`));
  const carry2 = mix.filter(s => s.carry);
  ok('باقي الجزئي ٣٠ دقيقة موجود في نفس اليوم', carry2.length === 1 && carry2[0].min === 30 && carry2[0].day === TODAY, mix);
  const left2 = JSON.parse(await c.ev(`JSON.stringify(window.__sp.leftToday())`));
  ok('الدقايق محسوبة على السقف: ١٢٠ فاضلة', left2.minutes === 120, left2);
  const todayPlanned = mix.filter(s => !s.carry && s.day === TODAY).length;
  ok('عدد الجلسات = جلسات النهارده المخططة بس (الباقي مش جلسة)', left2.sessions === todayPlanned, { left2, todayPlanned });
  const planned = mix.reduce((a, s) => a + s.min, 0);
  ok('القطع الموجودة في الخطة دقايقها مضبوطة', planned > 0, planned);
  /* الدقايق والعدد بنفس القاعدة: نقفل جلسة كاملة ونشوف الاتنين بيتحركوا بنفس المقدار */
  const AR = '٠١٢٣٤٥٦٧٨٩';
  const arNum = n => String(n).split('').map(ch => /[0-9]/.test(ch) ? AR[+ch] : ch).join('');
  const fmtDur = m => {
    m = Math.max(0, Math.round(m));
    const h = Math.floor(m / 60), r = m % 60;
    if (h === 0) return arNum(m) + ' دقيقة';
    const hs = h === 1 ? 'ساعة' : (h === 2 ? 'ساعتين' : arNum(h) + ' ساعات');
    if (r === 0) return hs;
    if (r === 30) return hs + ' ونص';
    return hs + ' و' + arNum(r) + ' دقيقة';
  };
  const shownMins = () => c.ev(`(()=>{const t=(document.querySelector('.herosub')||{innerText:''}).innerText;
    const m=t.match(/^متاح النهارده (.+?) من سقف/);return m?m[1]:null})()`);
  const beforeM = await c.ev(`(()=>({t:(document.querySelector('.herosub')||{innerText:''}).innerText,left:window.__sp.leftToday().minutes}))()`);
  const beforeShown = await shownMins();
  ok('الدقايق المعروضة في الكارت = leftToday().minutes', beforeShown === fmtDur(beforeM.left), { beforeShown, left: beforeM.left, expect: fmtDur(beforeM.left) });
  await openCell(c);
  await c.click('[data-act="start"]');
  const runDur = await c.ev(`(()=>{const st=window.__sp.state();const s=st.sessions.filter(x=>x.state==='running')[0];return s?Math.round((s.minutes||0)-(s.accMin||0)):0})()`);
  await advance(c, runDur);
  await sleep(120);
  await c.click('[data-act="done"]');
  const afterM = await c.ev(`(()=>({t:(document.querySelector('.herosub')||{innerText:''}).innerText,left:window.__sp.leftToday().minutes}))()`);
  const afterShown = await shownMins();
  ok('الدقايق في الكارت = leftToday().minutes وبتنقص بمقدار الجلسة اللي اتقفلت',
     runDur > 0 && beforeM.left - afterM.left === runDur && afterShown === fmtDur(afterM.left) && beforeM.t !== afterM.t,
     { beforeM, afterM, runDur, beforeShown, afterShown });
  const leftNow = JSON.parse(await c.ev(`JSON.stringify(window.__sp.leftToday())`));
  await c.ev(`(()=>{const n=document.querySelector('[data-act="nav"][data-screen="home"]');if(n)n.click();return true})()`);
  await sleep(300);
  const dom2 = await c.ev(`(()=>{const rows=[...document.querySelectorAll('.trow')];
    const openRows=rows.filter(r=>r.className.indexOf('st-done')<0);
    const plannedRows=openRows.filter(r=>!/باقي جلسة/.test(r.innerText)).length;
    const carryRows=openRows.filter(r=>/باقي جلسة/.test(r.innerText)).length;
    const sub=(document.querySelector('.herosub')||{innerText:''}).innerText;
    const p=document.querySelector('.tnext'); const pr=p?p.closest('.trow'):null;
    const ex=document.querySelector('.examline');
    return {plannedRows,carryRows,sub,pill:p?p.innerText.trim():null,pillId:pr?pr.getAttribute('data-id'):null,
            nextId:window.__sp.next()?window.__sp.next().id:null,exam:ex?ex.innerText:null}})()`);
  ok('الرقم والسطور من نفس التعريف: سطور مخططة = العدّاد', dom2.plannedRows === leftNow.sessions, { dom2, leftNow });
  ok('القطع المتبقي متسمّى في السطر وتحت الرقم', dom2.carryRows >= 1 && /باقي جلسة/.test(dom2.sub), dom2);
  ok('علامة «الجاية» كلمة على سطر الجلسة اللي nextSession بيقولها', dom2.pill === 'الجاية' && dom2.pillId === dom2.nextId, dom2);
  const rowBar = await c.ev(`(()=>{const hex=c=>{const m=c.match(/\\d+/g);return m?'#'+m.slice(0,3).map(n=>(+n).toString(16).padStart(2,'0')).join('').toUpperCase():null};
    const row=[...document.querySelectorAll('.trow')].filter(r=>r.className.indexOf('st-done')<0)[0];
    return {bar:row?hex(getComputedStyle(row).borderInlineStartColor):null,color:window.__sp.state().subjects[0].color}})()`);
  ok('لون المادة محفوظ على المادة وظاهر على سطر الجلسة', /^#[0-9A-F]{6}$/.test(rowBar.color || '') && rowBar.bar === rowBar.color, rowBar);
  await c.ev(`(()=>{const n=document.querySelector('[data-act="nav"][data-screen="subjects"]');if(n)n.click();return true})()`);
  await sleep(150);
  const dotCol = await c.ev(`(()=>{const hex=c=>{const m=c.match(/\\d+/g);return m?'#'+m.slice(0,3).map(n=>(+n).toString(16).padStart(2,'0')).join('').toUpperCase():null};
    const d=document.querySelector('.subjcard .sdot');return d?hex(getComputedStyle(d).backgroundColor):null})()`);
  ok('لون المادة ظاهر كنقطة على كارت المادة', dotCol === rowBar.color, { dotCol, color: rowBar.color });
  await c.click('[data-act="fab-add"]');
  await c.click('[data-act="toggle-add"][data-mode="subject"]');
  await c.ev(`(()=>{document.getElementById('newName').value='كيميا';document.getElementById('newExam').value='${plus(9)}';return true})()`);
  await c.click('.sw[data-c="#7C9CFF"]');
  await c.click('[data-act="add-subject-inline"]');
  const picked = await c.ev(`(()=>{const s=window.__sp.state().subjects.filter(x=>x.name==='كيميا')[0];return s?s.color:null})()`);
  ok('اللون اللي تختاره وقت الإضافة بيتحفظ على المادة', picked === '#7C9CFF', picked);
  await c.ev(`(()=>{const n=document.querySelector('[data-act="nav"][data-screen="home"]');if(n)n.click();return true})()`);
  await sleep(150);
  ok('سطر «امتحانات قريبة» بصياغة daysLeftText', !!dom2.exam && /امتحانات قريبة/.test(dom2.exam) && /فاضل/.test(dom2.exam), dom2);
  await c.kill();

  /* ===== ٣) بداية ١٥ دقيقة بعد التأجيل التالت + العدّاد ===== */
  section('التأجيل: بديل، بعدين ١٥ دقيقة، بعدين سؤال');
  c = await open('/tmp/sp-test-c');
  await c.go();
  await setupSubjects(c, [{ name: 'رياضة', exam: plus(6), total: 12 }, { name: 'فيزيا', exam: plus(8), total: 12 }], 180, 45);
  await toSplit(c);
  await openCell(c);
  await c.click('[data-act="not-now"]');
  const o1 = await c.ev(`document.getElementById('app').innerText`);
  ok('أول تأجيل: بديل واحد بس', /البديل الوحيد/.test(o1), o1.slice(0, 120));
  await c.click('[data-act="dismiss"]');
  await c.click('[data-act="not-now"]');
  const o2 = await c.ev(`document.getElementById('app').innerText`);
  ok('تاني تأجيل: بداية ١٥ دقيقة لنفس المادة', /15 دقيقة/.test(o2), o2.slice(0, 120));
  await c.click('[data-act="start-short"]');
  await advance(c, 15);
  await sleep(1100);
  await c.click('[data-act="done"]');
  const afterShort = await c.ev(`JSON.stringify({counter: window.__sp.state().subjects[0].postpone.count, sessions: window.__sp.state().sessions.filter(s=>!s.closed).length})`);
  ok('خلصان البداية القصيرة بيرجّع العدّاد صفر والجلسة تفضل مفتوحة', JSON.parse(afterShort).counter === 0, afterShort);
  await c.click('[data-act="dismiss"]');
  await openCell(c);
  await c.click('[data-act="not-now"]');
  await c.click('[data-act="dismiss"]');
  await c.click('[data-act="not-now"]');
  await c.click('[data-act="dismiss"]');
  await c.click('[data-act="not-now"]');
  const o3 = await c.ev(`document.getElementById('app').innerText`);
  ok('بعد ما العدّاد رجع صفر: التلات مرات بيوصلوا للسؤال', /مش فاهم المادة/.test(o3) && /طاقتي/.test(o3) && /المادة نفسها/.test(o3), o3.slice(0, 160));
  await c.click('[data-act="split"][data-answer="material"]');
  const names = await c.ev(`document.getElementById('part1name')!==null && document.getElementById('part2name')!==null`);
  ok('المادة نفسها: بيسأل اسم المهمتين', names === true);
  await c.ev(`(()=>{document.getElementById('part1name').value='تحليل المسألة';document.getElementById('part2name').value='حل تمارين';return true;})()`);
  await c.click('[data-act="split-named"]');
  const parts = JSON.parse(await c.ev(`JSON.stringify(window.__sp.state().sessions.filter(s=>!s.closed).map(s=>({min:s.minutes,day:s.day,afterBreak:!!s.afterBreak,label:s.label})))`));
  const pair = parts.filter(s => s.afterBreak || s.label === 'تحليل المسألة');
  ok('القسمين بيجمعوا لنفس دقايق الجلسة الأصلية', pair.reduce((a, s) => a + s.min, 0) === 45, parts);
  ok('القسمين بأسماء محددة', pair.some(s => s.label === 'تحليل المسألة') && pair.some(s => s.label === 'حل تمارين'), parts);
  await c.kill();

  /* ===== ٤) امتحان جوه ٣ أيام والسقف مليان: مفيش كسر للسقف ===== */
  section('امتحان جوه ٣ أيام والسقف مليان');
  c = await open('/tmp/sp-test-d');
  await c.go();
  await setupSubjects(c, [{ name: 'امتحان قريب', exam: plus(2), total: 6 }], 45, 45);
  await toSplit(c);
  await openCell(c);
  await c.click('[data-act="not-now"]');
  await c.click('[data-act="dismiss"]');
  await c.click('[data-act="not-now"]');
  await c.click('[data-act="dismiss"]');
  await c.click('[data-act="not-now"]');
  await c.click('[data-act="split"][data-answer="energy"]');
  const sp = JSON.parse(await c.ev(`JSON.stringify(window.__sp.state().sessions.filter(s=>!s.closed).map(s=>({min:s.minutes,day:s.day,carry:!!s.carry,shortfall:!!s.shortfall})))`));
  const second = sp.filter(s => s.carry || s.shortfall);
  ok('السقف مليان: القسم التاني بيفضل نفس اليوم', second.every(s => s.day === TODAY), sp);
  ok('السقف مليان: بيظهر نقص صريح بدل جلسة مخترعة', second.length === 1 && second[0].shortfall === true, sp);
  const todayCount = sp.filter(s => s.day === TODAY && !s.carry).length;
  ok('مفيش كسر للسقف', todayCount <= 1, { todayCount, sp });
  await c.kill();

  /* ===== ٥) تقليل عدد الجلسات تحت المخلص ===== */
  section('تقليل عدد الجلسات تحت المخلص');
  c = await open('/tmp/sp-test-e');
  await c.go();
  await setupSubjects(c, [{ name: 'مادة', exam: plus(6), total: 6 }], 180, 45);
  await toSplit(c);
  await openCell(c);
  await c.click('[data-act="start"]');
  await advance(c, 45);
  await c.click('[data-act="done"]');
  await c.click('[data-act="menu"]');
  await c.click('[data-act="nav"][data-screen="subjects"]');
  await c.ev(`document.querySelectorAll('.subjcard')[0].click(); true`);
  await sleep(300);
  await c.ev(`(()=>{const el=document.querySelector('[data-sub-total]');el.value='0';return true;})()`);
  await c.click('[data-act="save-total"]');
  const total = await c.ev(`window.__sp.state().subjects[0].total`);
  ok('مينفعش أقل من المخلص (١)', total === 1, total);
  await c.kill();

  /* ===== ٦) وضع التجربة معزول ===== */
  section('وضع التجربة معزول');
  c = await open('/tmp/sp-test-h');
  await c.go();
  await c.click('[data-act="demo"]');
  const demoHome = await c.ev(`document.getElementById('app').innerText`);
  ok('التجربة معلّمة بوضوح', /وضع التجربة/.test(demoHome) && /تجربة/.test(demoHome), demoHome.slice(0, 120));
  await c.click('[data-act="exit-demo"]');
  const afterExit = await c.ev(`JSON.stringify({demo: !!window.__sp.state().demo, subs: window.__sp.state().subjects.length, screen: window.__sp.state().ui.screen})`);
  ok('ابدأ خطتي بيخرج من التجربة وبيسيب الإعداد فاضي', JSON.parse(afterExit).demo === false && JSON.parse(afterExit).subs === 0 && JSON.parse(afterExit).screen === 'setup', afterExit);
  await c.kill();

  /* ===== ٧) اليوم يقفل والجلسة لسه مفتوحة: تحويل تلقائي لجزئي ===== */
  section('قفل اليوم والجلسة لسه مفتوحة');
  c = await open('/tmp/sp-test-i');
  await c.go();
  await setupSubjects(c, [{ name: 'مادة', exam: plus(6), total: 8 }], 180, 45);
  await toSplit(c);
  await openCell(c);
  await c.click('[data-act="start"]');
  await advance(c, 15);
  await c.click('[data-act="stopped"]');
  const openNow = JSON.parse(await c.ev(`JSON.stringify(window.__sp.state().sessions.filter(s=>!s.closed).map(s=>({min:s.minutes,acc:s.accMin,state:s.state})))`));
  ok('كمّل بعدين: الجلسة بتفضل مفتوحة بنفس هويتها', openNow.filter(x => x.state === 'paused').length === 1 && Math.round(openNow.filter(x => x.state === 'paused')[0].acc) === 15, openNow.slice(0, 3));
  await c.ev(`(()=>{const st=window.__sp.state();st.sessions.forEach(s=>{if(!s.closed&&s.startDay){s.startDay='${plus(-1)}';}});window.__sp.save();return true;})()`);
  await c.go();
  const conv = JSON.parse(await c.ev(`JSON.stringify({closed: window.__sp.state().sessions.filter(s=>s.closed).map(s=>Math.round(s.accMin)), carries: window.__sp.state().sessions.filter(s=>s.carry).map(s=>s.minutes)})`));
  ok('اليوم يقفل: الجلسة اتحوّلت جزئي بالدقايق الفعلية', conv.closed.length === 1 && conv.closed[0] === 15, conv);
  ok('اليوم يقفل: الباقي ٣٠ دقيقة رجع للخطة', conv.carries.length === 1 && conv.carries[0] === 30, conv);
  await c.kill();

  /* ===== ٨) جلسة شغالة واحدة وجلسة واقفة واحدة ===== */
  section('جلسة شغالة واحدة وجلسة واقفة واحدة');
  c = await open('/tmp/sp-test-j');
  await c.go();
  await setupSubjects(c, [{ name: 'رياضة', exam: plus(6), total: 12 }, { name: 'إنجليزي', exam: plus(8), total: 12 }], 180, 45);
  await toSplit(c);
  await openCell(c);
  await c.click('[data-act="start"]');
  await advance(c, 15);
  await c.click('[data-act="pause"]');
  const pausedOnce = JSON.parse(await c.ev(`JSON.stringify(window.__sp.state().sessions.filter(s=>!s.closed&&s.state==='paused').map(s=>({min:s.minutes,acc:Math.round(s.accMin)})))`));
  ok('وقفة واحدة: الجلسة بتفضل مفتوحة ومتوقفة عند ١٥', pausedOnce.length === 1 && pausedOnce[0].acc === 15, pausedOnce);
  await openCell(c);
  await c.click('[data-act="not-now"]');
  await openCell(c);
  await c.click('[data-act="start"]');
  await advance(c, 15);
  const runningNow = JSON.parse(await c.ev(`JSON.stringify(window.__sp.state().sessions.filter(s=>!s.closed).map(s=>({state:s.state,acc:Math.round(s.accMin)})))`));
  ok('بدء جلسة تانية مش بيقفل الواقفة ومش بيسأل', runningNow.filter(x => x.state === 'paused').length === 1 && runningNow.filter(x => x.state === 'running').length === 1, runningNow);
  await c.click('[data-act="pause"]');
  const chooser = await c.ev(`document.getElementById('app').innerText`);
  ok('وقفة تانية وفيه واحدة واقفة: بيختار', /فيه جلسة واقفة بالفعل/.test(chooser) && /هي الواقفة/.test(chooser), chooser.slice(0, 160));
  const keepId = await c.ev(`(()=>{const b=document.querySelectorAll('[data-act="keep-paused"]');return b[b.length-1].getAttribute('data-id')})()`);
  await c.ev(`(()=>{const b=[...document.querySelectorAll('[data-act="keep-paused"]')].find(x=>x.getAttribute('data-id')==='${keepId}');b.click();return true;})()`);
  await sleep(400);
  const afterChoice = JSON.parse(await c.ev(`JSON.stringify({open: window.__sp.state().sessions.filter(s=>!s.closed).map(s=>({state:s.state,min:s.minutes,acc:Math.round(s.accMin)})), carries: window.__sp.state().sessions.filter(s=>s.carry).map(s=>s.minutes)})`));
  ok('الاختيار: واحدة تفضل واقفة والتانية تقفل جزئي بالدقايق', afterChoice.open.filter(x => x.state === 'paused').length === 1, afterChoice);
  ok('الاختيار: باقي التانية يرجع للخطة', afterChoice.carries.length === 1 && afterChoice.carries[0] === 30, afterChoice);
  await c.kill();

  /* ===== ٩) شروط الشكل الخمسة ===== */
  section('شروط الشكل');
  c = await open('/tmp/sp-test-k');
  await c.go();
  await setupSubjects(c, [{ name: 'رياضة', exam: plus(6), total: 6 }], 180, 45);
  await toSplit(c);
  const cellsTxt = await c.ev(`[...document.querySelectorAll('[data-act="cell"]')].map(x=>x.innerText.split(String.fromCharCode(10)).join(' ')).join(' | ')`);
  ok('كل خلية فيها المادة والنوع والمدة', /رياضة · مذاكرة/.test(cellsTxt) && /٤٥/.test(cellsTxt), cellsTxt.slice(0, 140));
  ok('في خلية واحدة بس مكتوب عليها التالي', (await c.ev(`document.querySelectorAll('.st-next').length`)) === 1);
  ok('شريط الأسبوع الرفيع فيه ٧ خلايا', (await c.ev(`document.querySelectorAll('.wcell').length`)) === 7);
  await openCell(c);
  await c.click('[data-act="start"]');
  await advance(c, 15);
  await c.click('[data-act="pause"]');
  const pausedCell = await c.ev(`(()=>{const x=document.querySelector('[data-act="resume-cell"]');return x?x.innerText.split(String.fromCharCode(10)).join(' '):''})()`);
  ok('الخلية الواقفة مكتوب عليها كمّل', /كمّل/.test(pausedCell), pausedCell);
  await c.click('[data-act="resume-cell"]');
  const resumed = await c.ev(`JSON.stringify(window.__sp.state().sessions.filter(s=>!s.closed).map(s=>s.state))`);
  ok('الضغط على كمّل بيرجّع الجلسة شغالة', JSON.parse(resumed).indexOf('running') >= 0, resumed);
  await advance(c, 30);
  await c.click('[data-act="done"]');
  const doneCell = await c.ev(`(()=>{const x=document.querySelector('.sblk.st-done');return x?x.innerText.split(String.fromCharCode(10)).join(' '):''})()`);
  ok('الجلسة المخلصة متمايزة', /خلصت/.test(doneCell), doneCell);
  await c.kill();

  /* ===== ١٠) المدة بالساعات والدقايق ===== */
  section('المدة بالساعات والدقايق');
  c = await open('/tmp/sp-test-l');
  await c.go();
  await setupSubjects(c, [{ name: 'رياضة', exam: plus(6), total: 8 }], 180, 45);
  await toSplit(c);
  const home180 = await c.ev(`document.getElementById('app').innerText`);
  ok('سقف ١٨٠ بيتكتب ٣ ساعات', /٣ ساعات/.test(home180), home180.slice(0, 120));
  await c.ev(`(()=>{document.querySelector('[data-act="menu"]').click();return true})()`);
  await sleep(200);
  await c.click('[data-act="nav"][data-screen="more"]');
  await c.ev(`(()=>{document.getElementById('capH').value='1';document.getElementById('capM').value='30';document.querySelector('[data-act="save-settings"]').click();return true})()`);
  await sleep(300);
  const home90 = await c.ev(`document.getElementById('app').innerText`);
  ok('سقف ٩٠ بيتكتب ساعة ونص', /ساعة ونص/.test(home90), home90.slice(0, 140));
  ok('مفيش "صفر دقيقة" ملزوقة', !/صفر دقيقة/.test(home90));
  await c.ev(`(()=>{document.querySelector('[data-act="menu"]').click();return true})()`);
  await sleep(200);
  await c.click('[data-act="nav"][data-screen="more"]');
  await c.ev(`(()=>{document.getElementById('capH').value='2';document.getElementById('capM').value='0';document.getElementById('sess').value='60';document.querySelector('[data-act="save-settings"]').click();return true})()`);
  await sleep(300);
  await c.ev(`(()=>{document.querySelector('[data-act="menu"]').click();return true})()`);
  await sleep(200);
  await c.click('[data-act="nav"][data-screen="home"]');
  const cells60 = await c.ev(`[...document.querySelectorAll('[data-act="cell"]')].map(x=>x.innerText.split(String.fromCharCode(10)).join(' ')).join(' | ')`);
  ok('جلسة ٦٠ دقيقة بتتكتب ساعة في العرض المقسّم', /ساعة/.test(cells60), cells60.slice(0, 140));
  ok('سقف ١٢٠ بيتكتب ساعتين', /ساعتين/.test(await c.ev(`document.getElementById('app').innerText`)));
  await c.kill();

  /* ===== ١٠ب) التبديل بين العرضين وذاكرته ===== */
  section('التبديل بين العرضين');
  c = await open('/tmp/sp-test-m');
  await c.go();
  await setupSubjects(c, [{ name: 'رياضة', exam: plus(6), total: 8 }], 180, 45);
  ok('أول تشغيل: مضغوط', (await c.ev(`window.__sp.state().settings.view`)) === 'compact');
  await c.click('[data-act="toggle-view"]');
  ok('التبديل بيروح للمقسّم', (await c.ev(`window.__sp.state().settings.view`)) === 'split');
  ok('المقسّم فيه شريط أسبوع وأعمدة كبيرة', (await c.ev(`document.querySelectorAll('.wcell').length`)) === 7 && (await c.ev(`document.querySelectorAll('.scol').length`)) === 7);
  ok('المقسّم بيتسحب أفقيًا', (await c.ev(`(()=>{const el=document.getElementById('splitScroll');return el && el.scrollWidth > el.clientWidth})()`)) === true);
  await c.go();
  ok('التطبيق بيفتكر آخر اختيار بعد إعادة الفتح', (await c.ev(`window.__sp.state().settings.view`)) === 'split');
  await c.click('[data-act="toggle-view"]');
  ok('التبديل بيرجع للمضغوط', (await c.ev(`window.__sp.state().settings.view`)) === 'compact');
  await c.kill();

  /* ===== ١٠ج) إضافة مواد بعد الأولى ===== */
  section('إضافة مواد بعد الأولى');
  c = await open('/tmp/sp-test-n');
  await c.go();
  await setupSubjects(c, [{ name: 'رياضة', exam: plus(6), total: 8 }], 180, 45);
  const firstCount = await c.ev(`window.__sp.state().subjects.length`);
  ok('بدأنا بمادة واحدة', firstCount === 1, firstCount);
  const sessionsBefore = await c.ev(`window.__sp.state().sessions.length`);
  /* مادة تانية من شاشة المواد نفسها */
  await c.ev(`(()=>{document.querySelector('[data-act="menu"]').click();return true})()`);
  await sleep(200);
  await c.click('[data-act="nav"][data-screen="subjects"]');
  await c.click('[data-act="fab-add"]');
  const menuItems = await c.ev(`[...document.querySelectorAll('.addmenu .mitem')].map(x=>x.innerText.trim()).join('|')`);
  ok('الزرار العائم بيفتح قايمة فيها جلسة ومادة وامتحان', menuItems === 'جلسة|مادة|امتحان', menuItems);
  ok('شاشة المواد فيها زرار + مادة وهي مش فاضية', (await c.ev(`!!document.querySelector('[data-act="toggle-add"]')`)) === true);
  await c.click('[data-act="toggle-add"]');
  await c.ev(`(()=>{document.getElementById('newName').value='فيزيا';document.getElementById('newExam').value='${plus(9)}';document.querySelector('[data-act="add-subject-inline"]').click();return true})()`);
  await sleep(400);
  const afterSecond = JSON.parse(await c.ev(`JSON.stringify({names: window.__sp.state().subjects.map(s=>s.name), sessions: window.__sp.state().sessions.length})`));
  ok('المادة التانية اتضافت', afterSecond.names.length === 2 && afterSecond.names[1] === 'فيزيا', afterSecond.names);
  ok('الخطة اتحدّثت بجلسات المادة الجديدة', afterSecond.sessions > sessionsBefore, { before: sessionsBefore, after: afterSecond.sessions });
  /* مادة تالتة من القايمة -> شاشة الإعداد */
  await c.ev(`(()=>{document.querySelector('[data-act="menu"]').click();return true})()`);
  await sleep(200);
  await c.click('[data-act="nav"][data-screen="setup"]');
  const setupShown = await c.ev(`!!document.querySelector('[data-act="save-setup"]')`);
  ok('القايمة بتوصل لشاشة الإعداد', setupShown === true);
  await c.ev(`(()=>{document.querySelector('[data-draft="name"]').value='تفاضل';document.querySelector('[data-draft="exam"]').value='${plus(14)}';document.querySelector('[data-draft="total"]').value='10';document.querySelector('[data-act="save-setup"]').click();return true})()`);
  await sleep(400);
  const afterThird = JSON.parse(await c.ev(`JSON.stringify({names: window.__sp.state().subjects.map(s=>s.name), sessions: window.__sp.state().sessions.length})`));
  ok('المادة التالتة اتضافت من غير ما تمسح اللي قبلها', afterThird.names.length === 3 && afterThird.names[2] === 'تفاضل', afterThird.names);
  ok('الجلسات القديمة فضلت موجودة', afterThird.sessions > sessionsBefore, { before: sessionsBefore, after: afterThird.sessions });
  /* التلاتة بيظهروا في شاشة المواد وفي جدول الأسبوع */
  await c.ev(`(()=>{document.querySelector('[data-act="menu"]').click();return true})()`);
  await sleep(200);
  await c.click('[data-act="nav"][data-screen="subjects"]');
  const subsTxt = await c.ev(`document.getElementById('app').innerText`);
  ok('التلات مواد في شاشة المواد', /رياضة/.test(subsTxt) && /فيزيا/.test(subsTxt) && /تفاضل/.test(subsTxt), subsTxt.slice(0, 160));
  await c.ev(`(()=>{document.querySelector('[data-act="menu"]').click();return true})()`);
  await sleep(200);
  await c.click('[data-act="nav"][data-screen="home"]');
  await toSplit(c);
  const weekTxt = await c.ev(`document.getElementById('app').innerText`);
  const perSubject = JSON.parse(await c.ev(`JSON.stringify(window.__sp.state().subjects.map(x=>({n:x.name, s: window.__sp.state().sessions.filter(y=>y.subjectId===x.id).length})))`));
  ok('كل مادة ليها جلسات في الخطة', perSubject.every(x => x.s > 0), perSubject);
  ok('جدول الأسبوع فيه أكتر من مادة', (await c.ev(`(()=>{const t=document.getElementById('app').innerText;return ['رياضة','فيزيا','تفاضل'].filter(n=>t.indexOf(n)>=0).length})()`)) >= 2, weekTxt.slice(0, 200));
  ok('مفيش أخطاء في الصفحة', c.errors.length === 0, c.errors.slice(0, 2));
  await c.kill();

  /* ===== ١٠د) التنقل بين الأسابيع ===== */
  section('التنقل بين الأسابيع');
  c = await open('/tmp/sp-test-o');
  await c.go();
  await setupSubjects(c, [{ name: 'رياضة', exam: plus(20), total: 20 }], 180, 45);
  const thisWeek = await c.ev(`document.querySelector('.weeklbl').innerText`);
  ok('في الأول على الأسبوع الحالي', /الأسبوع الحالي/.test(thisWeek), thisWeek);
  ok('مفيش زرار اليوم وإحنا في الحالي', (await c.ev(`!!document.querySelector('[data-act="week-today"]')`)) === false);
  const days0 = await c.ev(`JSON.stringify([...document.querySelectorAll('.cday')].map(x=>x.innerText))`);
  /* قدّم ٥ أسابيع (يعبر الشهر) */
  for (let i = 0; i < 5; i++) { await c.click('[data-act="week-next"]'); }
  const farLabel = await c.ev(`document.querySelector('.weeklbl').innerText`);
  const days5 = await c.ev(`JSON.stringify([...document.querySelectorAll('.cday')].map(x=>x.innerText))`);
  ok('التقدم ٥ أسابيع بيغيّر الأيام', days5 !== days0, { days0, days5 });
  ok('الأسبوع البعيد معلّم كخطة', /خطة/.test(farLabel), farLabel);
  ok('زرار اليوم ظهر', (await c.ev(`!!document.querySelector('[data-act="week-today"]')`)) === true);
  /* ارجع خطوة خطوة — عبور الشهر راجع */
  for (let i = 0; i < 5; i++) { await c.click('[data-act="week-prev"]'); }
  const backDays = await c.ev(`JSON.stringify([...document.querySelectorAll('.cday')].map(x=>x.innerText))`);
  ok('الرجوع ٥ أسابيع بيرجّع نفس الأيام', backDays === days0, { days0, backDays });
  /* اروح بعيد وبعدين اليوم */
  for (let i = 0; i < 9; i++) { await c.click('[data-act="week-next"]'); }
  await c.click('[data-act="week-today"]');
  const backHome = await c.ev(`JSON.stringify([...document.querySelectorAll('.cday')].map(x=>x.innerText))`);
  ok('اليوم بيرجّع للأسبوع الحالي بضغطة', backHome === days0 && /الأسبوع الحالي/.test(await c.ev(`document.querySelector('.weeklbl').innerText`)), backHome);
  /* أسبوع فات: اللي حصل فعلاً مش الخطة */
  await c.click('[data-act="week-prev"]');
  const pastLabel = await c.ev(`document.querySelector('.weeklbl').innerText`);
  ok('الأسبوع اللي فات معلّم بإنه اللي حصل', /اللي حصل فعلاً/.test(pastLabel), pastLabel);
  const pastCells = await c.ev(`document.querySelectorAll('[data-act="cell"]').length + document.querySelectorAll('[data-act="resume-cell"]').length`);
  ok('الأسبوع اللي فات مافيهوش خلايا خطة', pastCells === 0, pastCells);
  /* وبعد ما نحط جلسة مخلصة في الأسبوع اللي فات تظهر */
  /* الأسبوع بيبدأ السبت: بنختار يوم مضمون إنه في الأسبوع اللي فات */
  const ntSinceSat = (new Date().getDay() + 1) % 7;
  const ntPastDay = plus(-(ntSinceSat + 1));
  await c.ev(`(()=>{const st=window.__sp.state();const d='${ntPastDay}';st.sessions.push({id:'old-1',subjectId:st.subjects[0].id,type:'study',minutes:45,day:d,accMin:45,closed:true,state:'closed',log:[{at:Date.now(),min:45,kind:'done'}],startDay:d,endDay:d});window.__sp.save();return true})()`);
  await c.go();
  ok('بعد إعادة الفتح رجع للأسبوع الحالي', /الأسبوع الحالي/.test(await c.ev(`document.querySelector('.weeklbl').innerText`)));
  await c.click('[data-act="week-prev"]');      /* الأسبوع اللي فيه الجلسة المسجلة */
  const pastTxt = await c.ev(`document.getElementById('app').innerText`);
  ok('الأسبوع اللي فات بيعرض الجلسة اللي اتعملت', /خلصت|✓/.test(pastTxt), pastTxt.slice(0, 200));
  ok('مفيش أخطاء في الصفحة', c.errors.length === 0, c.errors.slice(0, 2));
  await c.kill();

  /* ===== ١٠هـ) علامة الامتحان وفاضل كام يوم ===== */
  section('علامة الامتحان وفاضل كام يوم');
  c = await open('/tmp/sp-test-p');
  await c.go();
  /* معاد جوه الأسبوع المعروض (الجمعة آخر الأسبوع) عشان العلامة تبان مهما كان اليوم */
  const friOff = (5 - new Date().getDay() + 7) % 7;
  await setupSubjects(c, [{ name: 'رياضة', exam: plus(friOff), total: 8 }], 180, 45);
  const compactExam = await c.ev(`document.querySelectorAll('.exmark').length`);
  ok('علامة الامتحان ظاهرة في العرض المضغوط', compactExam >= 1, compactExam);
  await toSplit(c);
  const splitTxt = await c.ev(`document.getElementById('app').innerText`);
  ok('علامة الامتحان ظاهرة في العرض المقسّم', /امتحان:/.test(splitTxt), splitTxt.slice(0, 200));
  ok('فاضل كام يوم ظاهر جنب المادة', /فاضل|الامتحان النهارده/.test(splitTxt), splitTxt.slice(0, 300));
  const examDayCol = await c.ev(`(()=>{const cols=[...document.querySelectorAll('.scol')];const t=cols.find(x=>/امتحان:/.test(x.innerText));return t?t.innerText.split(String.fromCharCode(10))[0]:''})()`);
  ok('العلامة على اليوم الصح', examDayCol.length > 0, examDayCol);
  await c.kill();

  /* ===== ١٠و) مادة بالاسم والمعاد بس ===== */
  section('مادة بالاسم والمعاد بس');
  c = await open('/tmp/sp-test-q');
  await c.go();
  await setupSubjects(c, [{ name: 'أول مادة', exam: plus(12), total: 8 }], 180, 45);
  await c.ev(`(()=>{document.querySelector('[data-act="menu"]').click();return true})()`);
  await sleep(200);
  await c.click('[data-act="nav"][data-screen="subjects"]');
  await c.click('[data-act="fab-add"]');
  await c.click('[data-act="toggle-add"]');
  await c.ev(`(()=>{document.getElementById('newName').value='مادة بالحجم';document.getElementById('newExam').value='${plus(14)}';document.querySelector('[data-act="pick-size"][data-size="large"]').click();document.querySelector('[data-act="add-subject-inline"]').click();return true})()`);
  await sleep(400);
  const created = JSON.parse(await c.ev(`JSON.stringify(window.__sp.state().subjects.map(s=>({name:s.name,total:s.total,auto:!!s.totalAuto,size:s.size})))`));
  const made = created.filter(x => x.name === 'مادة بالحجم')[0];
  ok('المادة اتضافت من غير ما تدخل عدد جلسات', !!made && made.auto === true && made.total > 0, made);
  ok('العدد المحسوب منطقي (٦–٢٠)', made && made.total >= 6 && made.total <= 20, made);
  const planHas = await c.ev(`window.__sp.state().sessions.filter(s=>s.subjectId===(window.__sp.state().subjects.filter(x=>x.name==='مادة بالحجم')[0]||{}).id).length`);
  ok('الخطة اتبنت على العدد المحسوب', planHas > 0, planHas);
  /* معاد قريب: العدد يفضل منطقي */
  await c.ev(`(()=>{const st=window.__sp.state();const sub=st.subjects.filter(x=>x.name==='مادة بالحجم')[0];sub.exam='${plus(1)}';window.__sp.rebuild(false);window.__sp.save();return true})()`);
  await sleep(200);
  const near = JSON.parse(await c.ev(`JSON.stringify(window.__sp.state().subjects.filter(x=>x.name==='مادة بالحجم').map(s=>s.total))`));
  ok('معاد قريب: العدد بينزل ومش بيكسر الخطة', near[0] >= 2 && near[0] <= 6, near);
  ok('مفيش أخطاء في الصفحة', c.errors.length === 0, c.errors.slice(0, 2));
  await c.kill();

  /* ===== ١٠ز) خمس مواد مطوية ومستقلة ===== */
  section('خمس مواد مطوية');
  c = await open('/tmp/sp-test-r');
  await c.go();
  await setupSubjects(c, [{ name: 'م1', exam: plus(10), total: 6 }], 180, 45);
  await c.ev(`(()=>{const st=window.__sp.state();['م2','م3','م4','م5'].forEach(function(n,i){st.subjects.push({id:'x'+i,name:n,exam:'${plus(11)}',size:'medium',totalAuto:true,total:12,conf:null,weaknesses:[],postpone:{count:0,last:null}})});window.__sp.rebuild(false);window.__sp.save();return true})()`);
  await c.go();
  await c.ev(`(()=>{document.querySelector('[data-act="menu"]').click();return true})()`);
  await sleep(200);
  await c.click('[data-act="nav"][data-screen="subjects"]');
  const cards = await c.ev(`document.querySelectorAll('.subjcard').length`);
  ok('خمس كروت مطوية', cards === 5, cards);
  const openCount0 = await c.ev(`document.querySelectorAll('.subjcard.open').length`);
  ok('مفيش كارت مفتوح في الأول', openCount0 === 0, openCount0);
  const pageH0 = await c.ev(`document.body.scrollHeight`);
  /* افتح الأول وعدّل معاده */
  await c.ev(`document.querySelectorAll('.subjcard')[0].click(); true`);
  await sleep(300);
  ok('كارت واحد مفتوح بس', (await c.ev(`document.querySelectorAll('.subjcard.open').length`)) === 1);
  const othersBefore = await c.ev(`JSON.stringify(window.__sp.state().subjects.slice(1).map(s=>({name:s.name,exam:s.exam,total:s.total})))`);
  await c.ev(`(()=>{const el=document.querySelector('[data-sub-exam]');el.value='${plus(20)}';document.querySelector('[data-act="save-exam"]').click();return true})()`);
  await sleep(300);
  const othersAfter = await c.ev(`JSON.stringify(window.__sp.state().subjects.slice(1).map(s=>({name:s.name,exam:s.exam,total:s.total})))`);
  ok('تعديل مادة مبيغيّرش باقي المواد', othersBefore === othersAfter, { othersBefore, othersAfter });
  /* افتح التاني: الأول يتقفل */
  await c.ev(`document.querySelectorAll('.subjcard')[1].click(); true`);
  await sleep(300);
  const openNow2 = await c.ev(`document.querySelectorAll('.subjcard.open').length`);
  ok('فتح التاني بيقفل الأول', openNow2 === 1, openNow2);
  ok('كل مادة ليها كارت ووصول ليها', (await c.ev(`document.querySelectorAll('.subjcard').length`)) === 5);
  const pageH1 = await c.ev(`document.body.scrollHeight`);
  ok('خمس كروت مطوية بتاخد مساحة معقولة', pageH0 < 900, pageH0);
  ok('فتح كارت واحد بيضيف كارت واحد بس', (pageH1 - pageH0) < 900, { pageH0, pageH1 });
  const fabBox = await c.ev(`(()=>{const f=document.querySelector('.fab');if(!f)return null;const w=f.closest('.stickybar');return {pos:getComputedStyle(w).position,bg:getComputedStyle(f).backgroundColor}})()`);
  ok('الزرار العائم ثابت في الشاشة وبلون الأكسنت', !!fabBox && fabBox.pos === 'fixed' && fabBox.bg === 'rgb(62, 217, 198)', fabBox);
  await c.click('[data-act="fab-add"]');
  ok('زرار الإضافة ثابت وموجود', (await c.ev(`!!document.querySelector('.stickybar [data-act="toggle-add"]')`)) === true);
  ok('مفيش أخطاء في الصفحة', c.errors.length === 0, c.errors.slice(0, 2));
  await c.kill();

  /* ===== ١٠ح) الشكل: شريط سفلي عائم، كارت البطل، سطور النهاردة، شريحة الامتحان ===== */
  section('الشكل الجديد');
  c = await open('/tmp/sp-test-s');
  await c.go();
  await setupSubjects(c, [{ name: 'رياضة', exam: plus(5), total: 6 }], 180, 45);
  const pills = await c.ev(`[...document.querySelectorAll('.pillbar .pitem')].map(x=>x.getAttribute('data-screen')).join(',')`);
  ok('الشريط السفلي فيه أربع عناصر', pills === 'home,plan,subjects,more', pills);
  const active = await c.ev(`(()=>{const a=document.querySelector('.pitem.on');return a?a.getAttribute('data-screen')+':'+a.innerText.trim():''})()`);
  ok('العنصر النشط بس هو اللي بيبان اسمه', /^home:/.test(active) && /البيت/.test(active), active);
  ok('باقي العناصر أيقونات بس', (await c.ev(`[...document.querySelectorAll('.pitem:not(.on) .plbl')].every(x=>getComputedStyle(x).display==='none')`)) === true);
  const navBox = await c.ev(`(()=>{const p=document.querySelector('.pillbar');const r=p.getBoundingClientRect();return {fixed:getComputedStyle(p.parentElement).position,inside:Math.round(r.bottom)<=window.innerHeight,narrow:r.width<window.innerWidth}})()`);
  ok('الشريط عائم في الآخر وجواه الشاشة', navBox.fixed === 'fixed' && navBox.inside === true && navBox.narrow === true, navBox);
  const hero = await c.ev(`(document.querySelector('.heroline')||{innerText:''}).innerText`);
  ok('كارت البطل بيقول باقي النهاردة كام جلسة', /^باقي النهاردة/.test(hero) && /جلس/.test(hero), hero);
  ok('كارت البطل فيه الجلسة الجاية ومدتها', (await c.ev(`!!document.querySelector('.hero-next .hn-name') && !!document.querySelector('.hero-next .hn-dur')`)) === true);
  ok('جلسات النهاردة سطور', (await c.ev(`document.querySelectorAll('.trow').length`)) > 0);
  const rowParts = await c.ev(`(()=>{const r=document.querySelector('.trow');return {right:(r.querySelector('.tright')||{innerText:''}).innerText,dot:!!r.querySelector('.tdot'),st:(r.querySelector('.tst')||{innerText:''}).innerText}})()`);
  ok('كل سطر فيه المدة على اليمين ونقطة حالة وكلمة الحالة', /[٠-٩]+:[٠-٩]+|دقيقة|ساعة/.test(rowParts.right) && rowParts.dot === true && rowParts.st.length > 1, rowParts);
  ok('الكروت سطح زجاجي مش لون صريح', /blur/.test(await c.ev(`getComputedStyle(document.querySelector('.card')).backdropFilter`)));
  ok('مفيش أسطح بلون الأكسنت', (await c.ev(`[...document.querySelectorAll('.card,.subjcard,.trow,.cblk,.sblk')].every(x=>getComputedStyle(x).backgroundColor.indexOf('62, 217, 198')<0)`)) === true);
  await c.click('[data-act="nav"][data-screen="plan"]');
  ok('العنصر النشط اتنقل للخطة', (await c.ev(`document.querySelector('.pitem.on').getAttribute('data-screen')`)) === 'plan');
  ok('جدول الأسبوع سبع أيام كل يوم بسطوره', (await c.ev(`document.querySelectorAll('.day').length`)) === 7);
  const examChip = await c.ev(`(()=>{const e=document.querySelector('.chip.exam');if(!e)return null;return {t:e.innerText,bg:getComputedStyle(e).backgroundColor}})()`);
  ok('الامتحان شريحة ممتلئة بلون الأكسنت', !!examChip && /امتحان/.test(examChip.t) && examChip.bg === 'rgb(62, 217, 198)', examChip);
  await c.click('[data-act="nav"][data-screen="subjects"]');
  await c.click('[data-act="fab-add"]');
  await c.click('[data-act="add-entry"][data-mode="exam"]');
  ok('مدخل الامتحان بيفتح نموذج المادة', (await c.ev(`!!document.getElementById('newExam') && !!document.getElementById('newName')`)) === true);
  await c.click('[data-act="close-add"]');
  ok('قفل الإضافة بيرجّع الشاشة زي ما كانت', (await c.ev(`!document.getElementById('newExam')`)) === true);
  await c.click('[data-act="nav"][data-screen="more"]');
  /* حدود «امتحانات قريبة»: التعريف = امتحان جوه أيام الخطة (٢١) ولسه فيه جلسات مفتوحة */
  const origExam = await c.ev(`window.__sp.state().subjects[0].exam`);
  const setExam = d => c.ev(`(()=>{window.__sp.state().subjects[0].exam=${JSON.stringify(d)};window.__sp.rebuild(false);return true})()`);
  const readExam = () => c.ev(`(()=>{const n=document.querySelector('[data-act="nav"][data-screen="home"]');if(n)n.click();
    const e=document.querySelector('.examline');return e?e.innerText:null})()`);
  await setExam(plus(0)); const t0 = await readExam();
  ok('امتحان النهاردة: السطر بيقول الامتحان النهارده', !!t0 && /الامتحان النهارده/.test(t0), t0);
  await setExam(plus(1)); const t1 = await readExam();
  ok('امتحان بكرة: فاضل يوم', !!t1 && /فاضل يوم/.test(t1), t1);
  await setExam(plus(2)); const t2 = await readExam();
  ok('امتحان بعد يومين: فاضل يومين', !!t2 && /فاضل يومين/.test(t2), t2);
  await setExam(plus(21)); const t21 = await readExam();
  ok('امتحان على حد أيام الخطة (٢١): السطر بيظهر', !!t21 && /فاضل/.test(t21), t21);
  await setExam(plus(22)); const t22 = await readExam();
  ok('امتحان برّه أيام الخطة (٢٢): السطر بيختفي', t22 === null, t22);
  await setExam(plus(-1)); const tpast = await readExam();
  ok('امتحان فات: السطر بيختفي', tpast === null, tpast);
  const origTotal = await c.ev(`window.__sp.state().subjects[0].total`);
  await setExam(plus(5));
  const noSess = await c.ev(`(()=>{const st=window.__sp.state();const s=st.subjects[0];
    s.total=window.__sp.closedCount(s.id);window.__sp.rebuild(false);
    const n=document.querySelector('[data-act="nav"][data-screen="home"]');if(n)n.click();
    const e=document.querySelector('.examline');return {line:e?e.innerText:null,closed:window.__sp.closedCount(s.id)}})()`);
  ok('مفيش جلسات مفتوحة: السطر بيختفي حتى لو الامتحان جوه أيام الخطة', noSess.line === null, noSess);
  await c.ev(`(()=>{window.__sp.state().subjects[0].total=${JSON.stringify(origTotal)};window.__sp.rebuild(false);return true})()`);
  await setExam(origExam); await readExam();
  await c.ev(`(()=>{const n=document.querySelector('[data-act="nav"][data-screen="more"]');if(n)n.click();return true})()`);
  /* ملف النصوص المرشحة: الحقول متسقة والأرقام محسوبة مش مكتوبة بإيد */
  const qc = await c.ev(`fetch('/docs/quotes-candidates.json').then(r=>r.json())`);
  const ids = qc.map(x=>x.id);
  ok('كل نص ليه id فريد وحالة candidate', ids.length === new Set(ids).size && qc.every(x=>x.status==='candidate'), ids);
  ok('chars = طول النص نفسه وbucket مطابق للحد', qc.every(x=>x.chars === [...x.text].length && x.bucket === (x.chars<=90?'short':'long')), qc.map(x=>[x.id,x.chars,x.bucket]));
  ok('كل حديث ليه راوي ودرجة وترقيم، وكل آية اكتمالها واضح', qc.every(x=> x.kind==='hadith' ? (!!x.narrator && !!x.grade && !!x.numbering) : (x.grade===null && /آية كاملة/.test(x.completeness))), qc.map(x=>[x.id,x.kind,!!x.narrator]));
  ok('book_chapter عربي بس، ولينك مسلم بنفس صيغة الرقم',
     qc.filter(x=>x.kind==='hadith').every(x=> x.book_chapter && !/[A-Za-z]/.test(x.book_chapter))
     && qc.find(x=>x.id==='h-muslim-2699a').url === 'https://sunnah.com/muslim:2699a',
     qc.filter(x=>x.kind==='hadith').map(x=>[x.id,x.book_chapter,x.url]));
  ok('التدوير القصير للقصير بس، و٩٤:٦ مش فيه', qc.every(x=> x.short_rotation ? (x.bucket==='short') : true) && qc.find(x=>x.id==='q-094-006').short_rotation === false, qc.filter(x=>x.short_rotation).map(x=>x.id));
  ok('وسم النسخة في الصفحة 0.3.6', /0\.3\.6/.test(await c.ev(`document.getElementById('app').innerText`)));
  ok('مفيش أخطاء في الصفحة', c.errors.length === 0, c.errors.slice(0, 2));
  await c.kill();

  /* ===== ١٠ط) الفتح على جدول الأسبوع دايمًا ===== */
  section('الفتح على جدول الأسبوع');
  c = await open('/tmp/sp-test-t');
  await c.go();
  await setupSubjects(c, [{ name: 'رياضة', exam: plus(6), total: 8 }], 180, 45);
  await c.click('[data-act="nav"][data-screen="subjects"]');
  ok('اتنقلنا لشاشة المواد', (await c.ev(`window.__sp.state().ui.screen`)) === 'subjects');
  await c.go();
  const reopenScreen = await c.ev(`window.__sp.state().ui.screen`);
  ok('بعد إعادة الفتح التطبيق على جدول الأسبوع مش المواد', reopenScreen === 'home' && (await c.ev(`document.querySelectorAll('.ccol').length`)) === 7, reopenScreen);
  await openCell(c);
  ok('دخلنا تفاصيل جلسة', (await c.ev(`window.__sp.state().ui.screen`)) === 'detail');
  await c.go();
  const reopenDetail = await c.ev(`JSON.stringify({screen:window.__sp.state().ui.screen, detail:window.__sp.state().ui.detailId})`);
  ok('بعد إعادة الفتح مش بيرجع لتفاصيل الجلسة', JSON.parse(reopenDetail).screen === 'home' && JSON.parse(reopenDetail).detail === null, reopenDetail);
  for (let i = 0; i < 3; i++) { await c.click('[data-act="week-next"]'); }
  ok('اتقدمنا ٣ أسابيع', (await c.ev(`window.__sp.state().ui.weekOffset`)) === 3);
  await c.go();
  ok('بعد إعادة الفتح بيرجع للأسبوع الحالي',
    (await c.ev(`window.__sp.state().ui.weekOffset`)) === 0 && /الأسبوع الحالي/.test(await c.ev(`document.querySelector('.weeklbl').innerText`)),
    await c.ev(`window.__sp.state().ui.weekOffset`));
  await c.click('[data-act="menu"]');
  ok('القايمة فتحت', (await c.ev(`!!document.querySelector('.drawerwrap')`)) === true);
  await c.go();
  ok('القايمة المفتوحة مش بتفتح لوحدها بعد إعادة الفتح', (await c.ev(`!document.querySelector('.drawerwrap') && window.__sp.state().ui.menu === false`)) === true);
  ok('مفيش أخطاء في الصفحة', c.errors.length === 0, c.errors.slice(0, 2));
  await c.kill();

  /* ===== ١٠ي) مواعيد الصلاة والنوافذ ===== */
  section('مواعيد الصلاة والنوافذ');
  c = await open('/tmp/sp-test-u');
  await c.go();
  await setupSubjects(c, [{ name: 'رياضة', exam: plus(10), total: 8 }], 180, 45);
  await c.click('[data-act="nav"][data-screen="more"]');
  ok('الإعدادات فيها اختيار المدينة', (await c.ev(`!!document.getElementById('prayerCity')`)) === true);
  const line1 = await c.ev(`(()=>{const t=document.getElementById('app').innerText.split(String.fromCharCode(10));return (t.filter(x=>x.indexOf('مواعيد النهاردة')===0)[0]||'')})()`);
  ok('مواعيد النهاردة ظاهرة (٦ مواعيد + عنوان)', (line1.match(/:/g) || []).length === 7, line1);
  await c.ev(`(()=>{const s=document.getElementById('prayerCity');s.value='aswan';document.querySelector('[data-act="save-prayer"]').click();return true})()`);
  await sleep(400);
  const line2 = await c.ev(`(()=>{const t=document.getElementById('app').innerText.split(String.fromCharCode(10));return (t.filter(x=>x.indexOf('مواعيد النهاردة')===0)[0]||'')})()`);
  ok('تغيير المدينة بيغيّر المواعيد', line1 !== line2 && (line2.match(/:/g) || []).length === 7, { line1, line2 });
  const winCount = await c.ev(`(()=>{const st=window.__sp.state();const cc=ENG.CITIES[st.settings.prayer.city];const t=ENG.prayerTimes(ENG.isoOf(new Date()),cc[1],cc[2],-new Date().getTimezoneOffset()/60);return ENG.windowsOf(t).length})()`);
  ok('النهار متقسّم ٥ نوافذ بين الصلوات', winCount === 5, winCount);
  await c.click('[data-act="nav"][data-screen="home"]');
  const placed = await c.ev(`(()=>{const st=window.__sp.state();const t=ENG.isoOf(new Date());const cc=ENG.CITIES[st.settings.prayer.city];const w=ENG.windowsOf(ENG.prayerTimes(t,cc[1],cc[2],-new Date().getTimezoneOffset()/60));const ss=st.sessions.filter(s=>s.day===t);return {n:ss.length,ok:ss.every(s=>s.startMin!==null&&s.startMin!==undefined&&w.some(x=>s.startMin>=x[0]&&s.startMin+s.minutes<=x[1]))}})()`);
  ok('كل جلسة النهاردة جوه نافذة وبكامل مدتها', placed.n > 0 && placed.ok === true, placed);
  const clockRow = await c.ev(`(document.querySelector('.trow .tright')||{innerText:''}).innerText`);
  ok('السطر بيعرض ساعة الجلسة على اليمين', /[٠-٩]+:[٠-٩]+/.test(clockRow), clockRow);
  /* إدخال يدوي بنوافذ أقصر من الجلسة */
  await c.click('[data-act="nav"][data-screen="more"]');
  await c.click('[data-act="prayer-mode"][data-mode="manual"]');
  ok('الإدخال اليدوي فيه ٦ مواعيد', (await c.ev(`document.querySelectorAll('[data-prayer]').length`)) === 6);
  await c.ev(`(()=>{const v={fajr:'05:00',sunrise:'05:20',dhuhr:'05:40',asr:'06:00',maghrib:'06:20',isha:'06:40'};document.querySelectorAll('[data-prayer]').forEach(i=>{i.value=v[i.getAttribute('data-prayer')]});document.querySelector('[data-act="save-prayer"]').click();return true})()`);
  await sleep(400);
  const shortWins = await c.ev(`(()=>{const st=window.__sp.state();const t=ENG.isoOf(new Date());return {mode:st.settings.prayer.mode,today:st.sessions.filter(s=>s.day===t).length,total:st.sessions.length}})()`);
  ok('نوافذ أقصر من الجلسة: مفيش جلسات النهاردة', shortWins.mode === 'manual' && shortWins.today === 0, shortWins);
  await c.click('[data-act="nav"][data-screen="home"]');
  ok('الشاشة لسه شغالة بأعمدة الأسبوع', (await c.ev(`document.querySelectorAll('.ccol').length`)) === 7);
  ok('مفيش أخطاء في الصفحة', c.errors.length === 0, c.errors.slice(0, 2));
  /* رجوع للمدينة */
  await c.click('[data-act="nav"][data-screen="more"]');
  await c.click('[data-act="prayer-mode"][data-mode="auto"]');
  await sleep(300);
  const backToCity = await c.ev(`window.__sp.state().sessions.filter(s=>s.day===ENG.isoOf(new Date())).length`);
  ok('الرجوع للمدينة بيرجّع الجلسات', backToCity > 0, backToCity);
  /* المواعيد مش متاحة: الخطة بتتولد عادي */
  const fb = await c.ev(`(()=>{const subs=[{id:'a',name:'x',exam:'${plus(6)}',total:6,done:0,conf:3,weak:0}];const p=ENG.buildPlan(subs,'${TODAY}',{days:2,sess:45,capMin:180,subcap:3,examDates:{},reserved:{},windows:function(){return null}});return p.days[0].sessions.length})()`);
  ok('من غير مواعيد الخطة بتتولد عادي', fb > 0, fb);
  ok('مفيش أخطاء في الصفحة', c.errors.length === 0, c.errors.slice(0, 2));
  await c.kill();

  /* ===== ١٢) وقت الجلسة بإيدك: ضغط مطوّل وسحب داخل اليوم ===== */
  section('وقت الجلسة بإيدك: ضغط مطوّل وسحب');
  c = await open('/tmp/sp-test-v');
  await c.go();
  await setupSubjects(c, [{ name: 'رياضة', exam: plus(9), total: 12 }], 180, 45);
  await toSplit(c);
  const winToday = JSON.parse(await c.ev(`(()=>{const st=window.__sp.state();const t=ENG.isoOf(new Date());const cc=ENG.CITIES[st.settings.prayer.city];const tm=ENG.prayerTimes(t,cc[1],cc[2],-new Date().getTimezoneOffset()/60);return JSON.stringify(ENG.windowsOf(tm))})()`));
  const startsBefore = JSON.parse(await c.ev(`JSON.stringify(window.__sp.state().sessions.map(s=>({id:s.id,start:s.startMin,min:s.minutes,day:s.day})))`));
  const ntPick = startsBefore.filter(s => s.day === TODAY && s.start !== null && s.start !== undefined)[0];
  ok('قبل السحب: الجلسة واقعة جوه نافذة بكامل مدتها', !!ntPick && winToday.some(w => ntPick.start >= w[0] && ntPick.start + ntPick.min <= w[1]), { ntPick, winToday });
  const ntInWin = (t, m) => winToday.some(w => t >= w[0] && t + m <= w[1]);
  const longPressDrag = (id, dy) => c.ev(`(async()=>{
    const q='[data-id="'+${JSON.stringify(id)}+'"]';
    const el=document.querySelector('.split-scroll [data-act="cell"]'+q+', .split-scroll [data-act="resume-cell"]'+q+', .compact [data-act="cell"]'+q);
    if(!el) throw new Error('no cell for '+${JSON.stringify(id)});
    const r=el.getBoundingClientRect();
    const x=Math.round(r.left+r.width/2), y=Math.round(r.top+r.height/2);
    const base={bubbles:true,cancelable:true,clientX:x,clientY:y,pointerId:1,pointerType:'touch',isPrimary:true};
    el.dispatchEvent(new PointerEvent('pointerdown', base));
    await new Promise(res=>setTimeout(res,700));
    const dragging=document.body.classList.contains('dragsess');
    document.dispatchEvent(new PointerEvent('pointermove', Object.assign({},base,{clientY:y+${dy}})));
    await new Promise(res=>setTimeout(res,60));
    document.dispatchEvent(new PointerEvent('pointerup', Object.assign({},base,{clientY:y+${dy}})));
    await new Promise(res=>setTimeout(res,200));
    return dragging;
  })()`);
  const dragStarted = await longPressDrag(ntPick.id, 100);
  ok('الضغط المطوّل بيدخل وضع السحب', dragStarted === true, dragStarted);
  const afterDrag = JSON.parse(await c.ev(`JSON.stringify(window.__sp.state().sessions.map(s=>({id:s.id,start:s.startMin,min:s.minutes,day:s.day,manual:!!s.manualStart})))`));
  const ntMoved = afterDrag.filter(s => s.id === ntPick.id)[0];
  ok('السحب غيّر وقت الجلسة', !!ntMoved && ntMoved.start !== ntPick.start, { before: ntPick, after: ntMoved });
  ok('الجلسة بقت وقت يدوي', !!ntMoved && ntMoved.manual === true, ntMoved);
  ok('الجلسة اتحركت جوه نافذة صالحة', !!ntMoved && ntInWin(ntMoved.start, ntMoved.min), { ntMoved, winToday });
  ok('الجلسة فضلت في نفس اليوم', !!ntMoved && ntMoved.day === ntPick.day, ntMoved && ntMoved.day);
  const autoStartsBefore = startsBefore.filter(s => s.id !== ntPick.id).map(s => s.id + ':' + s.start).sort().join(',');
  const autoStartsAfter = afterDrag.filter(s => s.id !== ntPick.id).map(s => s.id + ':' + s.start).sort().join(',');
  ok('باقي الجلسات ما اتحركتش (التوزيع التلقائي زي ما هو)', autoStartsBefore === autoStartsAfter, { autoStartsBefore, autoStartsAfter });
  /* سحب بعيد لبرّه: لازم يقف على حدود نافذة صالحة */
  await longPressDrag(ntPick.id, -1400);
  const ntFar = JSON.parse(await c.ev(`JSON.stringify(window.__sp.state().sessions.filter(s=>s.id===${JSON.stringify(ntPick.id)}).map(s=>({start:s.startMin,min:s.minutes}))[0])`));
  ok('السحب لبرّه النوافذ بيرجع لنافذة صالحة', !!ntFar && ntInWin(ntFar.start, ntFar.min), { ntFar, winToday });
  /* الوقت اليدوي بيفضل بعد إعادة الفتح */
  await c.go();
  const afterReload = JSON.parse(await c.ev(`JSON.stringify(window.__sp.state().sessions.filter(s=>s.id===${JSON.stringify(ntPick.id)}).map(s=>({start:s.startMin,manual:!!s.manualStart}))[0])`));
  ok('الوقت اليدوي بيفضل بعد إعادة الفتح', !!afterReload && afterReload.start === ntFar.start && afterReload.manual === true, afterReload);
  ok('مفيش أخطاء في الصفحة', c.errors.length === 0, c.errors.slice(0, 2));
  await c.kill();

  /* ===== ١٣) حاجة طارئة: وقت محجوز والخطة بتتحرك حواليه ===== */
  section('حاجة طارئة: وقت محجوز والخطة بتتحرك حواليه');
  c = await open('/tmp/sp-test-w');
  await c.go();
  await setupSubjects(c, [{ name: 'رياضة', exam: plus(9), total: 12 }, { name: 'فيزيا', exam: plus(13), total: 12 }], 180, 45);
  await toSplit(c);
  const beforeBlock = JSON.parse(await c.ev(`JSON.stringify({total: window.__sp.state().sessions.filter(s=>!s.closed).length, today: window.__sp.state().sessions.filter(s=>!s.closed&&s.day===ENG.isoOf(new Date())).length, later: window.__sp.state().sessions.filter(s=>!s.closed&&s.day>ENG.isoOf(new Date())).length, left: window.__sp.leftToday().minutes})`));
  ok('قبل الحجز: النهاردة مليانة ٤ جلسات', beforeBlock.today === 4, beforeBlock);
  await c.ev(`(()=>{const b=[...document.querySelectorAll('[data-act="add-block"]')].find(x=>x.getAttribute('data-date')==='${TODAY}');if(!b)throw new Error('no add-block');b.click();return true})()`);
  await sleep(350);
  ok('فيه خانة للوقت المشغول', (await c.ev(`!!document.getElementById('blockMin')`)) === true);
  await c.ev(`(()=>{document.getElementById('blockMin').value='90';document.getElementById('blockLabel').value='ورقة';document.querySelector('[data-act="block-save"]').click();return true})()`);
  await sleep(500);
  const afterBlock = JSON.parse(await c.ev(`JSON.stringify({blocks: window.__sp.state().blocks.map(b=>({min:b.minutes,day:b.day,label:b.label})), total: window.__sp.state().sessions.filter(s=>!s.closed).length, today: window.__sp.state().sessions.filter(s=>!s.closed&&s.day===ENG.isoOf(new Date())).length, later: window.__sp.state().sessions.filter(s=>!s.closed&&s.day>ENG.isoOf(new Date())).length, left: window.__sp.leftToday().minutes})`));
  ok('الوقت المحجوز اتحفظ بمدة ٩٠ دقيقة', afterBlock.blocks.length === 1 && afterBlock.blocks[0].min === 90, afterBlock.blocks);
  ok('الجلسات اتحركت مش اتشالت', afterBlock.total === beforeBlock.total, { beforeBlock, afterBlock });
  ok('يوم الحجز نزل جلستين (٩٠ دقيقة)', afterBlock.today === beforeBlock.today - 2, { beforeBlock, afterBlock });
  ok('جلسات اتنقلت لأيام بعد كده', afterBlock.later === beforeBlock.later + 2, { beforeBlock, afterBlock });
  ok('فاضل النهارده نزل بالوقت المحجوز', afterBlock.left === beforeBlock.left - 90, { beforeBlock, afterBlock });
  const ntBlockTxt = await c.ev(`document.getElementById('app').innerText`);
  ok('الوقت المحجوز ظاهر في جدول الأسبوع', /مشغول|محجوز/.test(ntBlockTxt), ntBlockTxt.slice(0, 200));
  await c.ev(`(()=>{const b=document.querySelector('[data-act="del-block"]');if(!b)throw new Error('no del-block');b.click();return true})()`);
  await sleep(500);
  const afterDel = JSON.parse(await c.ev(`JSON.stringify({blocks: window.__sp.state().blocks.length, today: window.__sp.state().sessions.filter(s=>!s.closed&&s.day===ENG.isoOf(new Date())).length, total: window.__sp.state().sessions.filter(s=>!s.closed).length})`));
  ok('شيل الحجز بيرجّع الجلسات ليومها', afterDel.blocks === 0 && afterDel.today === beforeBlock.today && afterDel.total === beforeBlock.total, { beforeBlock, afterDel });
  ok('مفيش أخطاء في الصفحة', c.errors.length === 0, c.errors.slice(0, 2));
  await c.kill();

  /* ===== ١٤) ليلة الامتحان: ليلة متشددة وواضحة في الجدول ===== */
  section('ليلة الامتحان');
  c = await open('/tmp/sp-test-x');
  await c.go();
  /* مثال صاحب التطبيق: امتحان السبت، ومادة الاتنين. ليلة السبت (الجمعة) لوحدها، وليلة الاتنين (الأحد) لوحدها. */
  const ntSatOff = (6 - new Date().getDay() + 7) % 7;
  const ntSat = ntSatOff === 0 ? 7 : ntSatOff;
  const ntFri = plus(ntSat - 1), ntSun = plus(ntSat + 1);
  await setupSubjects(c, [{ name: 'امتحان السبت', exam: plus(ntSat), total: 8 }, { name: 'مادة الاتنين', exam: plus(ntSat + 2), total: 8 }], 180, 45);
  const planDays = JSON.parse(await c.ev(`JSON.stringify(window.__sp.state().plan.days.map(d=>({date:d.date,kind:d.kind,eve:d.eve||[]})))`));
  const friPlan = planDays.filter(d => d.date === ntFri)[0];
  const satPlan = planDays.filter(d => d.date === plus(ntSat))[0];
  const sunPlan = planDays.filter(d => d.date === ntSun)[0];
  ok('الليلة اللي قبل الامتحان متعلّمة كليلة امتحان', !!friPlan && friPlan.eve.length === 1, friPlan);
  ok('يوم الاحتياطي مش بيلغي ليلة الامتحان', !!friPlan && friPlan.kind === 'eve', friPlan && friPlan.kind);
  const friWin = JSON.parse(await c.ev(`(()=>{const st=window.__sp.state();const cc=ENG.CITIES[st.settings.prayer.city];const tm=ENG.prayerTimes('${ntFri}',cc[1],cc[2],-new Date().getTimezoneOffset()/60);return JSON.stringify(ENG.windowsOf(tm))})()`));
  const ntNight = friWin[friWin.length - 1];
  const friSess = JSON.parse(await c.ev(`JSON.stringify(window.__sp.state().sessions.filter(s=>s.day==='${ntFri}').map(s=>({type:s.type,start:s.startMin,min:s.minutes,sub:s.subjectId})))`));
  ok('الليلة فيها تثبيت أو مراجعة للمادة اللي امتحانها بكرة', friSess.some(s => s.type === 'consolidate' || s.type === 'review'), friSess);
  ok('جلسة الليلة جوه نافذة الليل (المغرب → العشاء)',
    friSess.some(s => s.start !== null && s.start >= ntNight[0] && s.start + s.min <= ntNight[1]), { friSess, ntNight });
  ok('ليلة الامتحان جلسات متعددة مش جلسة واحدة', friSess.length > 1, friSess);
  ok('ومش فتح اليوم كله (سقف المادة)', friSess.length <= 3, friSess);
  ok('كل جلسة في الليلة جوه نافذة بكامل مدتها',
    friSess.every(s => s.start !== null && friWin.some(w => s.start >= w[0] && s.start + s.min <= w[1])), { friSess, friWin });
  ok('نوم محفوظ: مفيش جلسة بعد نهاية الليلة',
    friSess.every(s => s.start !== null && s.start + s.min <= ntNight[1]), { friSess, ntNight });
  ok('في فاصل بين جلسات الليلة اللي في نفس النافذة',
    friSess.slice().sort((a, b) => a.start - b.start).every((s, i, arr) => i === 0 ||
      arr[i - 1].start + arr[i - 1].min + 10 <= s.start ||
      !friWin.some(w => s.start >= w[0] && s.start + s.min <= w[1] && arr[i - 1].start >= w[0] && arr[i - 1].start + arr[i - 1].min <= w[1])),
    friSess);
  ok('ليلة السبت وليلة الاتنين متعاملين كل واحد لوحده',
    !!satPlan && satPlan.eve.length === 0 && !!sunPlan && sunPlan.eve.length === 1 && sunPlan.eve[0] !== friPlan.eve[0], { satPlan, sunPlan });
  await toSplit(c);
  const ntEveTxt = await c.ev(`document.getElementById('app').innerText`);
  ok('ليلة الامتحان باينة في الجدول', /ليلة امتحان/.test(ntEveTxt), ntEveTxt.slice(0, 240));
  ok('مفيش أخطاء في الصفحة', c.errors.length === 0, c.errors.slice(0, 2));
  await c.kill();

  /* ===== ١٤ب) استثناء الـ٢٥: ليلة قصيرة بتاخد جلسة أساسية مقصوصة ===== */
  section('استثناء الـ٢٥ في الليلة القصيرة');
  c = await open('/tmp/sp-test-x2');
  await c.go();
  const ntTrim = JSON.parse(await c.ev(`(()=>{
    const W = [[300,340],[340,380],[380,420],[420,460],[1050,1079]];
    const W24 = [[300,340],[340,380],[380,420],[420,460],[1050,1074]];
    const FULL = [[300,340],[340,380],[380,420],[420,460],[1023,1100]];
    const MID = [[300,329],[360,380]];
    const subs = [{id:1,name:'كيميا',exam:'${plus(9)}',total:6,done:0,conf:3,weak:0}];
    const p = ENG.buildPlan(subs, '${plus(0)}', {days:1, capMin:180, lightMin:45, sess:45, subcap:3, windows:function(){return W}});
    const d = p.days[0];
    return JSON.stringify({
      night: ENG.nightSlots(W,45), trim: ENG.nightTrim(W,45),
      n24: ENG.nightSlots(W24,45), fullTrim: ENG.nightTrim(FULL,45), mid: ENG.windowSlots(MID,45),
      slots: d.slots, lens: d.lens, nightWin: W[W.length-1]
    });
  })()`));
  ok('الليلة ٢٩ دقيقة بتتحسب جلسة مقصوصة', ntTrim.night === 1 && ntTrim.trim === 29, ntTrim);
  ok('ليلة ٢٤ دقيقة مش جلسة', ntTrim.n24 === 0, ntTrim);
  ok('ليلة شايلة جلسة كاملة مفيش فيها قص', ntTrim.fullTrim === 0, ntTrim);
  ok('نافذة ٢٩ دقيقة في وسط النهار مش جلسة', ntTrim.mid === 0, ntTrim);
  const ntTrimIdx = ntTrim.lens.map((m, i) => m !== 45 ? i : -1).filter(i => i >= 0);
  ok('في الخطة جلسة واحدة مقصوصة بطول الليلة',
    ntTrimIdx.length === 1 && ntTrim.lens[ntTrimIdx[0]] === 29, ntTrim);
  ok('الجلسة المقصوصة جوه الليلة بطولها',
    ntTrimIdx.length === 1 && ntTrim.slots[ntTrimIdx[0]] >= ntTrim.nightWin[0] &&
    ntTrim.slots[ntTrimIdx[0]] + ntTrim.lens[ntTrimIdx[0]] <= ntTrim.nightWin[1], ntTrim);
  ok('باقي جلسات اليوم بكامل مدتها', ntTrim.lens.filter(m => m === 45).length === ntTrim.lens.length - ntTrimIdx.length, ntTrim);
  ok('مفيش أخطاء في الصفحة', c.errors.length === 0, c.errors.slice(0, 2));
  await c.kill();

  /* ===== ١٥) ليلة امتحان في يوم عادي: المادة كلها في الليلة ===== */
  section('ليلة امتحان في يوم عادي: مذاكرة متشددة في الليلة');
  c = await open('/tmp/sp-test-y');
  await c.go();
  await setupSubjects(c, [{ name: 'امتحان بكرة', exam: plus(1), total: 6 }, { name: 'بعيدة', exam: plus(12), total: 8 }], 180, 45);
  const eveNow = JSON.parse(await c.ev(`JSON.stringify({day: window.__sp.state().plan.days[0], sessions: window.__sp.state().sessions.filter(s=>s.day===ENG.isoOf(new Date())).map(s=>({type:s.type,start:s.startMin,min:s.minutes,sub:s.subjectId}))})`));
  ok('النهاردة ليلة امتحان', eveNow.day.eve.length === 1, eveNow.day);
  const eveMine = eveNow.sessions.filter(s => s.sub === eveNow.day.eve[0]);
  ok('المادة اللي امتحانها بكرة واخدة أكتر من جلسة في ليلتها (مذاكرة متشددة)', eveMine.length >= 2, eveNow.sessions);
  ok('المادة واخدة أولوية الليلة قبل باقي المواد', eveNow.sessions.slice(0, eveMine.length).every(s => s.sub === eveNow.day.eve[0]), eveNow.sessions);
  ok('مفيش تجاوز لسقف المادة في اليوم', eveMine.length <= 3, eveMine.length);
  const eveWin = JSON.parse(await c.ev(`(()=>{const st=window.__sp.state();const cc=ENG.CITIES[st.settings.prayer.city];const tm=ENG.prayerTimes(ENG.isoOf(new Date()),cc[1],cc[2],-new Date().getTimezoneOffset()/60);return JSON.stringify(ENG.windowsOf(tm))})()`));
  const eveNight = eveWin[eveWin.length - 1];
  const ntCons = eveNow.sessions.filter(s => s.type === 'consolidate')[0];
  ok('التثبيت واقع في الليلة', !!ntCons && ntCons.start >= eveNight[0] && ntCons.start + ntCons.min <= eveNight[1], { ntCons, eveNight });
  ok('مفيش جلسة برّه نافذة', eveNow.sessions.every(s => s.start !== null && eveWin.some(w => s.start >= w[0] && s.start + s.min <= w[1])), eveNow.sessions);
  ok('مفيش أخطاء في الصفحة', c.errors.length === 0, c.errors.slice(0, 2));
  await c.kill();

  /* ===== ١٤ج) إعلان سعة الليلة لما ترتفع فوق سعة نوع اليوم ===== */
  section('إعلان سعة الليلة');
  c = await open('/tmp/sp-test-x3');
  await c.go();
  const rise = JSON.parse(await c.ev(`(()=>{
    const W = [[300,420],[420,540],[540,660],[660,780],[1020,1140]];
    const mk = (day, exam) => ENG.buildPlan([{id:1,name:'م',exam:exam,total:9,done:0,conf:3,weak:0}], day,
      {days:1, capMin:180, lightMin:45, sess:45, subcap:3, windows:function(){return W}}).days[0];
    const fri = mk('2026-12-18','2026-12-19');
    const mon = mk('2026-12-21','2026-12-22');
    return JSON.stringify({friKind:fri.kind, friCap:fri.capSlots, friBase:fri.baseSlots,
                           monKind:mon.kind, monCap:mon.capSlots, monBase:mon.baseSlots});
  })()`));
  ok('ليلة على يوم احتياطي: السعة بترتفع فوق سعة النوع',
    rise.friKind === 'eve' && rise.friBase === 1 && rise.friCap > rise.friBase, rise);
  ok('ليلة على يوم عادي: مفيش ارتفاع لو السعة أصلاً أعلى', rise.monCap === rise.monBase, rise);
  const ntSatOff3 = (6 - new Date().getDay() + 7) % 7;
  const ntSat3 = ntSatOff3 === 0 ? 7 : ntSatOff3;
  await setupSubjects(c, [{ name: 'امتحان السبت', exam: plus(ntSat3), total: 8 }], 180, 45);
  await c.click('[data-act="menu"]');
  await c.click('[data-act="nav"][data-screen="plan"]');
  const planTxt3 = await c.ev(`document.getElementById('app').innerText`);
  ok('الخطة بتعلن سعة الليلة لما ترتفع', /سعة الليلة/.test(planTxt3), planTxt3.slice(0, 300));
  ok('الإعلان بيقول السعة القديمة والجديدة', /سعة الليلة/.test(planTxt3) && /بدل/.test(planTxt3), planTxt3.slice(0, 400));
  const examTags = JSON.parse(await c.ev(`JSON.stringify([...document.querySelectorAll('.day')].filter(x=>x.querySelector('.chip.exam')).map(x=>x.querySelector('.tag').innerText.trim()))`));
  ok('يوم الامتحان مش متعلّم عادي', examTags.length > 0 && examTags.every(t => t === 'امتحان'), examTags);
  ok('مفيش أخطاء في الصفحة', c.errors.length === 0, c.errors.slice(0, 2));
  await c.kill();

  /* ===== ١١) تصدير واستيراد ملفات ===== */
  section('تصدير واستيراد');
  c = await open('/tmp/sp-test-f');
  await c.go();
  await setupSubjects(c, [{ name: 'مادة أ', exam: plus(5), total: 6 }], 120, 45);
  await c.click('[data-act="menu"]');
  await c.click('[data-act="nav"][data-screen="more"]');
  const exported = await c.ev(`(()=>{const p=Object.assign({}, window.__sp.state(), {app:'0.2.1', exportedAt:new Date().toISOString()});return JSON.stringify(p)})()`);
  ok('التصدير بيطلع ملف JSON كامل', exported.length > 200 && JSON.parse(exported).subjects.length === 1);
  await c.kill();
  c = await open('/tmp/sp-test-g');
  await c.go();
  await setupSubjects(c, [{ name: 'مادة تانية', exam: plus(3), total: 3 }], 90, 25);
  await c.click('[data-act="menu"]');
  await c.click('[data-act="nav"][data-screen="more"]');
  await c.ev(`(()=>{
    const json=${JSON.stringify(exported)};
    const dt=new DataTransfer();
    dt.items.add(new File([json],'backup.json',{type:'application/json'}));
    const inp=document.getElementById('importFile');
    inp.files=dt.files;
    inp.dispatchEvent(new Event('change',{bubbles:true}));
    return true;
  })()`);
  await sleep(600);
  const preview = await c.ev(`document.getElementById('app').innerText`);
  ok('الاستيراد بيعرض اللي في الملف قبل ما يستبدل', /اللي في الملف/.test(preview) && /مادة أ/.test(preview), preview.slice(0, 200));
  ok('مفيش عنصر إنجليزي ظاهر في شاشة الاستيراد', !/No file chosen|Choose File/.test(preview) && /اختار ملف للاستيراد/.test(preview), preview.slice(0, 200));
  const beforeNames = await c.ev(`JSON.stringify(window.__sp.state().subjects.map(s=>s.name))`);
  await c.click('[data-act="import-confirm"]');
  const after = await c.ev(`JSON.stringify({names: window.__sp.state().subjects.map(s=>s.name), banner: (document.querySelector('.banner')||{innerText:''}).innerText})`);
  const afterObj = JSON.parse(after);
  ok('الاستيراد بيرجّع المواد بعد التأكيد', afterObj.names[0] === 'مادة أ', afterObj.names);
  ok('بعد الاستيراد في تراجع', /تم الاستيراد/.test(afterObj.banner) && /تراجع/.test(afterObj.banner), afterObj.banner);
  await c.click('[data-act="undo-import"]');
  const undone = await c.ev(`JSON.stringify(window.__sp.state().subjects.map(s=>s.name))`);
  ok('التراجع بيرجّع اللي كان قبل الاستيراد', undone === beforeNames, { undone, beforeNames });
  ok('مفيش أخطاء في الصفحة', c.errors.length === 0, c.errors.slice(0, 3));
  await c.kill();

  /* ===== ١٦) تعارض مجمّع: مثبّتة + وقت محجوز + ليلة امتحان في نفس اليوم ===== */
  section('تعارض مجمّع: مثبّتة + حجز + ليلة امتحان');
  c = await open('/tmp/sp-test-z');
  await c.go();
  await setupSubjects(c, [{ name: 'امتحان بكرة', exam: plus(1), total: 8 }, { name: 'بعيدة', exam: plus(12), total: 8 }], 180, 45);
  const ntPinId = await c.ev(`(()=>{const st=window.__sp.state();const s=st.sessions.filter(x=>x.day==='${TODAY}'&&!x.closed)[0];if(!s)throw new Error('no session today');s.manualStart=true;window.__sp.save();return s.id})()`);
  await c.go();
  await c.ev(`(()=>{const b=[...document.querySelectorAll('[data-act="add-block"]')].find(x=>x.getAttribute('data-date')==='${TODAY}');if(!b)throw new Error('no add-block');b.click();return true})()`);
  await sleep(350);
  await c.ev(`(()=>{document.getElementById('blockMin').value='90';document.getElementById('blockLabel').value='ورقة';document.querySelector('[data-act="block-save"]').click();return true})()`);
  await sleep(700);
  const comb = JSON.parse(await c.ev(`(()=>{const st=window.__sp.state();const day=st.plan.days.filter(d=>d.date==='${TODAY}')[0];
    const today=st.sessions.filter(s=>!s.closed&&s.day==='${TODAY}');
    const cc=ENG.CITIES[st.settings.prayer.city];
    const tm=ENG.prayerTimes('${TODAY}',cc[1],cc[2],-new Date().getTimezoneOffset()/60);
    const win=ENG.windowsOf(tm);
    const placed=today.filter(s=>s.startMin!==null&&s.startMin!==undefined);
    return JSON.stringify({pin: today.filter(s=>s.id===${JSON.stringify(ntPinId)}).map(s=>({start:s.startMin,min:s.minutes,manual:!!s.manualStart})),
      today: today.length, eve: day?day.eve:null, blocks: st.blocks.length,
      inWin: placed.every(s=>win.some(w=>s.startMin>=w[0]&&s.startMin+s.minutes<=w[1])),
      nightEnd: win[win.length-1][1],
      lastEnd: placed.length?Math.max.apply(null,placed.map(s=>s.startMin+s.minutes)):0,
      left: window.__sp.leftToday().minutes})})()`));
  ok('المثبّتة فضلت مثبّتة بعد الحجز', comb.pin.length===1 && comb.pin[0].manual===true, comb.pin);
  ok('الحجز اتسجل والنهارده سعتها نزلت', comb.blocks===1 && comb.today<4, comb);
  ok('اليوم متعلّم كليلة امتحان', Array.isArray(comb.eve) && comb.eve.length===1, comb.eve);
  ok('كل جلسات النهارده جوه نوافذ بكامل مدتها', comb.inWin===true, comb);
  ok('مفيش جلسة بعد نهاية الليلة', comb.lastEnd<=comb.nightEnd, comb);
  ok('فاضل النهارده اتخصم منه الحجز', comb.left<=90, comb);
  ok('مفيش أخطاء في الصفحة', c.errors.length===0, c.errors.slice(0,2));
  await c.kill();

  section('التذكيرات: الجدول والنص والترحيل');
  c = await open('/tmp/sp-test-rem');
  await c.go();
  const REMDAY = plus(1), REMPAST = plus(-1);
  const bootState = JSON.parse(await c.ev(`JSON.stringify(window.__sp.syncState())`));
  ok('فتح التطبيق مش بيبعت جدول', bootState.hash === null && bootState.booting === false, bootState);
  const rem = JSON.parse(await c.ev(`(()=>{
    const st = window.__sp.state();
    const day = '${REMDAY}', past = '${REMPAST}';
    st.subjects = [{ id: 'sub1', name: 'رياضة', exam: null, color: null }];
    const mk = (id, d, start, extra) => Object.assign({ id: id, subjectId: 'sub1', day: d, startMin: start, minutes: 45, closed: false, state: null }, extra || {});
    const base = [mk('a1', day, 600), mk('a2', day, null), mk('a3', day, 720, { closed: true }), mk('a4', past, 600)];
    const at = (lead, list) => {
      st.sessions = list; st.settings.remindLead = lead;
      return window.__sp.reminders().map(r => ({ id: r.id, at: r.at, title: r.title, text: r.text }));
    };
    const off = at(-1, base), zero = at(0, base), s10 = at(10, base), s30 = at(30, base), s10b = at(10, base);
    const many = [];
    for (let i = 0; i < 40; i++) many.push(mk('m' + i, day, 480 + i));
    const rot = at(10, many);
    return JSON.stringify({ off: off, zero: zero, s10: s10, s30: s30, s10b: s10b, rot: rot,
      quotes: window.__sp.quotes(), start: new Date(day + 'T00:00:00').getTime() + 600 * 60000,
      lead: window.__sp.remindLead() });
  })()`));
  const remIds = xs => xs.map(r => r.id);
  ok('«مقفول» بيرجّع جدول فاضي', rem.off.length === 0, rem.off);
  ok('صفر (مش خيار في القايمة) بيرجّع جدول فاضي', rem.zero.length === 0, rem.zero);
  ok('«قبلها ١٠» بيدي تذكير واحد للجلسة', rem.s10.length === 1 && rem.s10[0].id === 'a1', rem.s10);
  ok('التذكير بييجي قبل البداية بالمدة المختارة', rem.s10[0] && rem.s10[0].at === rem.start - 10 * 60000, { at: rem.s10[0] && rem.s10[0].at, start: rem.start });
  ok('الجلسة اللي من غير وقت بداية مبتاخدش تذكير', remIds(rem.s10).every(x => x.indexOf('a2') !== 0), remIds(rem.s10));
  ok('الجلسة المقفولة مبتاخدش تذكير', remIds(rem.s10).every(x => x.indexOf('a3') !== 0), remIds(rem.s10));
  ok('الجلسة اللي وقتها عدّى مبتاخدش تذكير', remIds(rem.s10).every(x => x.indexOf('a4') !== 0), remIds(rem.s10));
  ok('تغيير المدة بيغيّر تذكير «قبل» بنفس الفرق', rem.s30[0] && rem.s10[0] && (rem.s10[0].at - rem.s30[0].at === 20 * 60000), { s10: rem.s10[0] && rem.s10[0].at, s30: rem.s30[0] && rem.s30[0].at });
  ok('المدة المختارة بتتحفظ في الإعدادات', rem.lead === 10, rem.lead);
  const texts = rem.quotes.map(q => q.text);
  const preEntries = rem.rot;
  const used = preEntries.map(r => (r.text || '').split(' — ')[0]).filter(Boolean);
  ok('كل تذكير في الأربعين ليه نص من المعتمدين', preEntries.length === 40 && preEntries.every(r => r.text === '' || texts.some(t => r.text.indexOf(t + ' — ') === 0)), preEntries.filter(r => r.text && !texts.some(t => r.text.indexOf(t + ' — ') === 0)).slice(0, 2));
  ok('مفيش نص من برّه المعتمدين', used.every(u => texts.indexOf(u) !== -1), used.filter(u => texts.indexOf(u) === -1).slice(0, 3));
  ok('النص بيدور بين أكتر من نص', new Set(used).size > 1, new Set(used).size);
  ok('نفس المدخل مرتين بيدي نفس الجدول بالحرف', JSON.stringify(rem.s10) === JSON.stringify(rem.s10b), { a: rem.s10, b: rem.s10b });
  const syncCalls = JSON.parse(await c.ev(`(()=>{
    const calls = [];
    window.AndroidReminders = {
      sync: function (p) { calls.push(p); return true; },
      status: function () { return '{"granted":true,"exact":true,"hasStore":true}'; },
      requestPermission: function () {}
    };
    const st = window.__sp.state();
    st.sessions = [{ id: 'b1', subjectId: 'sub1', day: '${REMDAY}', startMin: 600, minutes: 45, closed: false }];
    st.settings.remindLead = 10;
    window.__sp.save();
    const after1 = calls.length;
    window.__sp.save();
    const after2 = calls.length;
    st.settings.remindLead = 30;
    window.__sp.save();
    const after3 = calls.length;
    return JSON.stringify({ after1: after1, after2: after2, after3: after3,
      same: after3 > 1 ? calls[0] === calls[1] : null,
      booting: window.__sp.syncState().booting, hash: !!window.__sp.syncState().hash });
  })()`));
  ok('تعديل صريح بيبعت الجدول مرة واحدة', syncCalls.after1 === 1, syncCalls);
  ok('حفظ تاني من غير تغيير مش بيبعت تاني', syncCalls.after2 === 1, syncCalls);
  ok('تغيير مدة التذكير بيبعت جدول جديد', syncCalls.after3 === 2 && syncCalls.same === false, syncCalls);
  ok('الفتح بيسيب البصمة زي ما هي', syncCalls.booting === false && syncCalls.hash === true, syncCalls);
  const clearCalls = JSON.parse(await c.ev(`(()=>{
    const calls = [];
    window.AndroidReminders = {
      sync: function (p) { calls.push(p); return true; },
      status: function () { return '{"granted":true,"exact":true,"hasStore":true}'; },
      requestPermission: function () {}
    };
    const st = window.__sp.state();
    st.sessions = [{ id: 'd1', subjectId: 'sub1', day: '${REMDAY}', startMin: 600, minutes: 45, closed: false }];
    st.settings.remindLead = 10;
    window.__sp.save();
    const filled = calls[calls.length - 1];
    st.settings.remindLead = -1;
    window.__sp.save();
    const off = calls[calls.length - 1];
    st.settings.remindLead = 10;
    window.__sp.save();
    const back = calls[calls.length - 1];
    st.sessions = [];
    window.__sp.save();
    const deleted = calls[calls.length - 1];
    return JSON.stringify({ filled: filled, off: off, back: back, deleted: deleted, count: calls.length });
  })()`));
  ok('«مقفول» بعد جدول مليان بيبعت جدول فاضي صراحة', clearCalls.filled !== '[]' && clearCalls.off === '[]', clearCalls);
  ok('الرجوع من «مقفول» بيسجّل الجدول تاني', clearCalls.back !== '[]', clearCalls.back);
  ok('مسح آخر جلسة بيبعت جدول فاضي', clearCalls.deleted === '[]', clearCalls.deleted);
  const mig = JSON.parse(await c.ev(`(()=>{
    const calls = [];
    window.__storeHas = false;
    window.AndroidReminders = {
      sync: function (p) { calls.push(p); return true; },
      status: function () { return JSON.stringify({ granted: true, exact: true, hasStore: window.__storeHas }); },
      requestPermission: function () {}
    };
    const st = window.__sp.state();
    st.sessions = [{ id: 'e1', subjectId: 'sub1', day: '${REMDAY}', startMin: 600, minutes: 45, closed: false }];
    st.settings.remindLead = 10;
    window.__sp.migrate();
    const empty = calls.length;
    window.__sp.migrate();
    const again = calls.length;
    window.__storeHas = true;
    window.__sp.migrate();
    const filled = calls.length;
    return JSON.stringify({ empty: empty, again: again, filled: filled });
  })()`));
  ok('مخزن الجافا الفاضي بياخد الجدول (ترحيل)', mig.empty === 1, mig);
  ok('مخزن الجافا اللي فيه جدول مش بياخد بعت عند الفتح', mig.filled === mig.again, mig);
  ok('مفيش أخطاء في الصفحة', c.errors.length === 0, c.errors.slice(0, 2));
  await c.kill();

  server.close();
  console.log('\n' + passes + ' نجح، ' + fails + ' فشل');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });

async function open2(profile) {
  const list0 = await fetch(`http://127.0.0.1:${PORT}/json/list`).catch(() => null);
  const proc = spawn(CHROME, ['--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars',
    '--remote-debugging-port=' + PORT, '--user-data-dir=' + profile, '--window-size=412,900', 'about:blank'], { stdio: 'ignore' });
  for (let i = 0; i < 200; i++) { try { const r = await fetch(`http://127.0.0.1:${PORT}/json/list`); if (r.ok) break; } catch (e) {} await sleep(100); }
  const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
  const page = list.find(t => t.type === 'page');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let id = 0; const pending = new Map(); const errors = [];
  const send = (method, params = {}) => new Promise((res, rej) => {
    const my = ++id; pending.set(my, m => m.error ? rej(new Error(method + ' ' + JSON.stringify(m.error))) : res(m.result));
    ws.send(JSON.stringify({ id: my, method, params }));
  });
  ws.onmessage = ev => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); return; }
    if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
    if (m.method === 'Page.javascriptDialogOpening') send('Page.handleJavaScriptDialog', { accept: true });
  };
  await send('Page.enable'); await send('Runtime.enable');
  const ev = async expr => {
    const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error('page error: ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text));
    return r.result.value;
  };
  const go = async () => {
    await send('Page.navigate', { url: `http://127.0.0.1:${HTTP}/preview/study-planner.html` });
    for (let i = 0; i < 60; i++) {
      const r = await send('Runtime.evaluate', { expression: "!!document.querySelector('[data-act]') || !!document.querySelector('[data-draft]')", returnByValue: true });
      if (r.result && r.result.value) { await sleep(150); return; }
      await sleep(100);
    }
  };
  const click = async sel => { await ev(`document.querySelector(${JSON.stringify(sel)}).click(); true`); await sleep(250); };
  return { ev, go, click, errors, kill: () => { ws.close(); proc.kill('SIGKILL'); } };
}
