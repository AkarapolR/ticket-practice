/* Page code: shows one step at a time and passes clicks to the simulated sale in sim.js. */
{
  const $ = id => document.getElementById(id);
  const STORE = 'ticket-practice-v1';
  const HOLD_SECONDS = 60;
  const DATES = { 13: 'เสาร์ 13 ก.พ. 2570', 14: 'อาทิตย์ 14 ก.พ. 2570' };
  // Which time bucket each step belongs to, for the summary at the end.
  const BUCKET = { queue: 'queue', date: 'zone', map: 'zone', seats: 'seats', pay: 'pay' };
  const BUCKET_NAME = { queue: 'รอคิว', zone: 'เลือกรอบและโซน', seats: 'เลือกที่นั่ง', pay: 'ตรวจและจ่ายเงิน' };

  const num = n => Math.round(n).toLocaleString('en-US');
  const clock = s => Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0');
  const spoken = s => (s >= 60 ? `${Math.floor(s / 60)} นาที ` : '') + `${Math.floor(s % 60)} วินาที`;
  const now = () => performance.now() / 1000;
  const between = (a, b) => a + Math.random() * (b - a);
  const rowName = r => String.fromCharCode(65 + r);

  let run = null;       // the round being played
  let view = 'home';
  let busy = false;     // true while a fake page load blocks clicks
  let toastTimer = 0;

  /* ---------- saved settings and results (this browser only) ---------- */
  const load = () => { try { return JSON.parse(localStorage.getItem(STORE)) || {}; } catch { return {}; } };
  const save = patch => { try { localStorage.setItem(STORE, JSON.stringify({ ...load(), ...patch })); } catch { /* private mode */ } };

  /* ---------- small helpers ---------- */
  function toast(text) {
    $('toast').textContent = text;
    $('toast').hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { $('toast').hidden = true; }, 2600);
  }

  // Pretend the website is slow. The sale keeps going meanwhile.
  function wait(text, seconds, then) {
    const mine = run;
    busy = true;
    $('busyText').textContent = text;
    $('busy').hidden = false;
    setTimeout(() => {
      if (run !== mine) return;
      busy = false;
      $('busy').hidden = true;
      then();
    }, seconds * 1000);
  }

  function countTime() {
    const t = now();
    if (run && BUCKET[view] && !run.over) run.spent[BUCKET[view]] += t - run.mark;
    if (run) run.mark = t;
  }

  function show(name) {
    countTime();
    view = name;
    for (const s of document.querySelectorAll('main > section')) s.hidden = s.id !== name;
    $('hud').hidden = !BUCKET[name];
    $('toast').hidden = true;
    if (name !== 'done') document.body.classList.remove('won');
    scrollTo(0, 0);
    const h = $(name).querySelector('h1,h2');
    h.tabIndex = -1;
    h.focus({ preventScroll: true });
  }

  /* ---------- stadium plan ---------- */
  const RADII = [[188, 138, 258, 200], [268, 208, 342, 276], [352, 284, 458, 382]]; // inner x,y then outer x,y
  const SPAN = [130, 130, 100]; // degrees each ring reaches to either side of the bottom
  const point = (rx, ry, deg) => {
    const a = deg * Math.PI / 180;
    return [480 + rx * Math.sin(a), 296 + ry * Math.cos(a)].map(v => v.toFixed(1)).join(' ');
  };
  function shape(z) {
    const [ax, ay, bx, by] = RADII[z.ring], span = SPAN[z.ring], step = 2 * span / Sim.PLAN[z.ring].length;
    const l = -span + z.at * step, r = l + step;
    const mix = f => [ax + (bx - ax) * f, ay + (by - ay) * f];
    // from and to: 0 is the edge near the pitch, 1 is the outer edge
    const path = (from, to, price) => {
      const [x0, y0] = mix(from), [x1, y1] = mix(to);
      return `<path class="p${price}" d="M${point(x0, y0, l)}A${x0} ${y0} 0 0 0 ${point(x0, y0, r)}L${point(x1, y1, r)}A${x1} ${y1} 0 0 1 ${point(x1, y1, l)}Z"/>`;
    };
    const split = z.cheapFrom < z.rows, [mx, my] = mix(split ? 0.36 : 0.5), [tx, ty] = point(mx, my, l + step / 2).split(' ');
    return `<g class="z r${z.ring} l${z.price}" data-zone="${z.id}">`
      + (split ? path(0, 0.7, z.price) + path(0.7, 1, 1200) : path(0, 1, z.price))
      + `<text x="${tx}" y="${ty}">${z.id}</text></g>`;
  }
  const planSvg = `<svg viewBox="8 40 944 650" role="img" aria-label="ผังสนามจำลอง เวทีอยู่ด้านบน โซน E3 อยู่ด้านล่างหันเข้าหาเวที">
    <ellipse cx="480" cy="296" rx="178" ry="128" fill="var(--pitch)"/>
    <path d="M330 150V74Q480 40 630 74V150Z" fill="var(--ink)"/>
    <path d="M344 92h70v44h-70zM426 88h108v48h-108zM546 92h70v44h-70z" fill="var(--bg)" opacity=".28"/>
    <path d="M472 150h16v44a22 22 0 1 1-16 0z" fill="var(--ink)"/>
    <text x="480" y="112" fill="var(--bg)" style="font-size:24px;display:block">เวที</text>
    <text x="400" y="300" fill="#1c2b02" style="font-size:20px">ยืน A</text><text x="560" y="300" fill="#1c2b02" style="font-size:20px">ยืน B</text>
    ${Sim.ZONES.map(shape).join('')}</svg>`;
  $('homeMap').innerHTML = planSvg;
  $('liveMap').innerHTML = planSvg;

  const goalZones = Sim.ZONES.filter(z => z.price === Sim.TARGET.price).sort((a, b) => a.id.localeCompare(b.id));
  $('zoneList').innerHTML = goalZones.map(z =>
    `<button data-zone="${z.id}"><b>${z.id}</b><span class="bar"><i></i></span></button>`).join('');

  function drawAvailability() {
    for (const g of $('liveMap').querySelectorAll('.z')) {
      g.classList.toggle('out', Sim.freeShare(run.sale.zones.get(g.dataset.zone)) === 0);
    }
    for (const b of $('zoneList').children) {
      const share = Sim.freeShare(run.sale.zones.get(b.dataset.zone), Sim.TARGET.price);
      b.disabled = share === 0;
      b.querySelector('i').style.width = share * 100 + '%';
      b.setAttribute('aria-label', `โซน ${b.dataset.zone} ว่าง ${Math.round(share * 100)} เปอร์เซ็นต์`);
    }
  }

  /* ---------- the round, step by step ---------- */
  function start() {
    const level = document.querySelector('[name=level]:checked').value, skip = $('skip').checked;
    save({ level, skip });
    run = {
      level, sale: Sim.createSale(level), openAt: now(), last: now(), mark: now(),
      date: null, zone: null, picked: [], held: null, steals: 0, secured: null, over: false,
      spent: { queue: 0, zone: 0, seats: 0, pay: 0 },
    };
    run.allPairs = pairsNow();
    if (skip) {
      run.openAt -= run.sale.sellOut * 0.06; // as if you had a good place in the queue
      show('date');
    } else {
      run.openAt += 5;
      $('buy').disabled = true;
      show('wait');
    }
    tick();
  }

  function joinQueue(place) {
    const slow = run.sale.sellOut / 120;
    run.queue = { place, from: now(), seconds: (4 + place / 2000) * Math.sqrt(slow) };
    if (view !== 'queue') show('queue');
  }

  const zone = () => run.sale.zones.get(run.zone);
  const pairsNow = () => goalZones.reduce((n, z) => n + Sim.pairsLeft(run.sale.zones.get(z.id), Sim.TARGET.price), 0);
  const seatName = s => `แถว ${rowName(Sim.rowOf(zone(), s))} เลข ${s % zone().cols + 1}`;

  function openZone(id) {
    if (busy) return;
    if (Sim.freeShare(run.sale.zones.get(id)) === 0) return toast(`โซน ${id} หมดแล้ว เลือกโซนอื่น`);
    wait('กำลังโหลดผังที่นั่ง', between(0.35, 0.8), () => {
      run.zone = id;
      run.picked = [];
      drawSeats();
      show('seats');
      $('gridBox').scrollLeft = ($('grid').offsetWidth - $('gridBox').clientWidth) / 2;
    });
  }

  function drawSeats() {
    const z = zone();
    $('zoneName').textContent = `โซน ${z.id} ราคา ${num(z.price)}`;
    let html = '';
    for (let r = 0; r < z.rows; r++) {
      if (r === z.cheapFrom) html += '<p>ตั้งแต่แถวนี้ลงไปราคา 1,200</p>';
      html += `<span>${rowName(r)}</span>`;
      for (let c = 0; c < z.cols; c++) {
        const s = r * z.cols + c;
        html += `<button class="seat p${Sim.priceOf(z, s)}${z.state[s] ? ' x' : ''}" data-seat="${s}" aria-label="${seatName(s)}">${c + 1}</button>`;
      }
    }
    $('grid').style.setProperty('--cols', z.cols);
    $('grid').innerHTML = html;
    drawPicked();
  }

  function drawPicked() {
    const p = run.picked, two = p.length === 2, ok = two && Sim.adjacent(zone(), p);
    for (const b of $('grid').querySelectorAll('.me')) b.classList.remove('me');
    for (const s of p) seatButton(s).classList.add('me');
    $('picked').className = two && !ok ? 'warn' : '';
    $('picked').textContent = !p.length ? 'เลือก 2 ที่ติดกันในแถวเดียว'
      : !two ? `${seatName(p[0])} เลือกอีก 1 ที่`
        : `${seatName(p[0])} กับ ${ok ? 'เลข ' + (p[1] % zone().cols + 1) + ' ติดกัน' : seatName(p[1]) + ' ไม่ติดกัน'}`;
    $('confirm').disabled = !two;
  }
  const seatButton = s => $('grid').querySelector(`[data-seat="${s}"]`);

  function pick(s) {
    if (zone().state[s] !== Sim.FREE) return toast('ที่นี่มีคนซื้อไปแล้ว');
    if (run.picked.includes(s)) run.picked = run.picked.filter(x => x !== s);
    else if (run.picked.length === 2) return toast('ครบ 2 ที่แล้ว กดที่เดิมเพื่อยกเลิกก่อน');
    else run.picked = [...run.picked, s].sort((a, b) => a - b);
    drawPicked();
  }

  function confirmSeats() {
    wait('กำลังล็อกที่นั่ง อย่ารีเฟรช', between(0.7, 1.4), () => {
      if (run.picked.length < 2) return toast('ไม่ทัน มีคนยืนยันที่นั่งนี้ก่อน เลือกใหม่');
      const z = zone();
      Sim.hold(z, run.picked);
      run.held = { seats: run.picked, until: now() + HOLD_SECONDS };
      run.secured = now() - run.openAt;
      const each = run.picked.map(s => Sim.priceOf(z, s)), total = each[0] + each[1] + 2 * Sim.FEE;
      const lines = [['รอบ', DATES[run.date]], ['โซน', z.id], ['ที่นั่ง', run.picked.map(seatName).join(' และ ')],
        ['ราคาต่อใบ', [...new Set(each)].map(num).join(' และ ') + ' บาท'], ['รวมค่าออกบัตรใบละ 30', num(total) + ' บาท']];
      $('bill').innerHTML = lines.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('');
      show('pay');
    });
  }

  function giveBack(message) {
    Sim.release(zone(), run.held.seats);
    run.held = null;
    run.picked = [];
    run.secured = null;
    show('map');
    if (message) toast(message);
  }

  /* ---------- the end of a round ---------- */
  function finish(paid) {
    countTime();
    run.over = true;
    const wrong = paid ? Sim.problems(run.date, zone(), run.held.seats) : [];
    const ok = paid && !wrong.length;
    $('verdict').textContent = ok ? `ได้ 2 ที่ติดกัน หลังเปิดขาย ${spoken(run.secured)}`
      : paid ? 'ได้บัตร แต่ไม่ตรงเป้าหมาย' : 'ไม่ทัน ที่ติดกันราคา 1,500 หมดแล้ว';
    $('advice').textContent = advice(paid, wrong);
    document.body.classList.toggle('won', ok);
    const steps = Object.entries(run.spent).filter(([, s]) => s > 0), most = Math.max(...steps.map(([, s]) => s), 1);
    $('bars').innerHTML = steps.map(([k, s]) =>
      `<div><span>${BUCKET_NAME[k]}</span><span class="bar"><i style="width:${s / most * 100}%"></i></span><b>${s.toFixed(1)} วิ</b></div>`).join('');
    const past = [{ level: run.level, ok, secs: run.secured, zone: paid ? run.zone : null }, ...(load().past || [])].slice(0, 50);
    save({ past });
    drawPast();
    show('done');
  }

  function advice(paid, wrong) {
    if (wrong.includes('date')) return 'เลือกผิดรอบ ต้องเป็นเสาร์ 13 ก.พ. วันจริงให้อ่านวันที่ในหน้าสรุปก่อนจ่าย เพราะจ่ายแล้วคืนไม่ได้';
    if (wrong.includes('price')) return 'ราคาไม่ใช่ 1,500 ถ้าอยู่ในโซน E3G ถึง E3N ให้เลือกแถว A ถึง H เท่านั้น';
    if (wrong.includes('apart')) return '2 ที่นี้ไม่ติดกัน ดูข้อความแถบล่างก่อนกดยืนยันทุกครั้ง';
    if (run.steals >= 2) return `โดนแย่ง ${run.steals} ครั้ง ลองเริ่มจากโซนที่ไกลจากตรงกลาง เช่น E3E หรือ E3P และเลือกแถวกลางๆ แทนแถวหน้า`;
    if (!paid) return 'ลองเลือกโซนให้เร็วขึ้น พอเห็นที่ว่าง 2 ที่ติดกันให้กดเลย ไม่ต้องหาที่ดีที่สุด';
    if (run.spent.zone > 10) return 'ช้าตอนเลือกโซน จดลำดับโซนที่อยากได้ไว้ 3 โซนก่อนเริ่ม';
    if (run.spent.seats > 12) return 'ช้าตอนเลือกที่นั่ง พอเห็นที่ว่าง 2 ที่ติดกันให้กดเลย';
    return run.level === 'brutal' ? 'ทำได้ดีมาก ซ้อมอีก 2-3 รอบให้มือชิน' : 'ทำได้ดี ลองเพิ่มความเร็วอีกระดับ';
  }

  function drawPast() {
    const past = load().past || [], won = past.filter(p => p.ok);
    $('past').hidden = !past.length;
    if (!past.length) return;
    $('pastSum').textContent = `ได้ตามเป้า ${won.length} จาก ${past.length} รอบ`
      + (won.length ? ` เร็วสุด ${spoken(Math.min(...won.map(p => p.secs)))}` : '');
    $('pastList').innerHTML = past.slice(0, 4).map(p => {
      const level = Sim.LEVELS[p.level] || Sim.LEVELS.faster;
      return `<li><span>${level.name}</span><span>${/^[A-Z0-9]{3}$/.test(p.zone) ? p.zone : 'ไม่ได้'}</span><span>${p.ok ? 'ตรงเป้า ' + clock(p.secs) : p.zone ? 'ไม่ตรงเป้า' : 'บัตรหมดก่อน'}</span></li>`;
    }).join('');
  }

  /* ---------- the clock: runs five times a second ---------- */
  function tick() {
    if (!run || run.over) return;
    const t = now(), dt = t - run.last, sinceOpen = t - run.openAt;
    run.last = t;

    if (view === 'wait') {
      $('count').textContent = Math.max(0, Math.ceil(-sinceOpen));
      $('buy').disabled = sinceOpen < 0;
    }
    if (sinceOpen < 0) return;

    const inSeats = view === 'seats';
    const fresh = Sim.advance(run.sale, sinceOpen, run.zone);
    if (inSeats && run.picked.length) fresh.push(...Sim.rush(run.sale, run.zone, run.picked, dt));
    if (inSeats && fresh.length) {
      for (const s of fresh) seatButton(s).classList.add('x', 'hit');
      const stolen = run.picked.filter(s => fresh.includes(s));
      if (stolen.length) {
        run.steals++;
        if (!busy) toast(`${stolen.map(seatName).join(' และ ')} โดนแย่งไปแล้ว`);
        run.picked = run.picked.filter(s => !stolen.includes(s));
        drawPicked();
      }
    }

    const pairs = pairsNow();
    $('clock').textContent = clock(sinceOpen);
    $('pairs').textContent = num(pairs);
    $('pairsBar').style.width = pairs / run.allPairs * 100 + '%';

    if (view === 'queue') {
      const done = (t - run.queue.from) / run.queue.seconds;
      $('pos').textContent = num(Math.max(0, run.queue.place * (1 - done)));
      $('posBar').style.width = Math.min(1, done) * 100 + '%';
      if (done >= 1) show('date');
    }
    if (view === 'map') drawAvailability();
    if (view === 'pay' && !busy) {
      const left = run.held.until - t;
      $('hold').textContent = clock(Math.max(0, left));
      if (left <= 0) giveBack('หมดเวลาจ่ายเงิน ที่นั่งถูกปล่อยแล้ว');
    }
    if (!pairs && !run.held && !busy) finish(false);
  }
  setInterval(tick, 200);

  /* ---------- buttons ---------- */
  $('setup').addEventListener('submit', e => { e.preventDefault(); start(); });
  $('buy').addEventListener('click', () => joinQueue(between(2000, 18000)));
  $('refresh').addEventListener('click', () => {
    joinQueue(20000);
    toast('รีเฟรชแล้วต้องไปต่อท้ายคิวใหม่');
  });
  $('date').addEventListener('click', e => {
    const b = e.target.closest('[data-date]');
    if (!b) return;
    run.date = b.dataset.date;
    show('map');
    drawAvailability();
  });
  for (const id of ['liveMap', 'zoneList']) {
    $(id).addEventListener('click', e => {
      const z = e.target.closest('[data-zone]');
      if (z) openZone(z.dataset.zone);
    });
  }
  $('grid').addEventListener('click', e => {
    const b = e.target.closest('.seat');
    if (b && !busy) pick(Number(b.dataset.seat));
  });
  $('back').addEventListener('click', () => { run.picked = []; show('map'); drawAvailability(); });
  $('confirm').addEventListener('click', confirmSeats);
  $('redo').addEventListener('click', () => giveBack());
  $('payNow').addEventListener('click', () => wait('กำลังจ่ายเงินจำลอง อย่ากดย้อนกลับ', 1.8, () => finish(true)));
  $('again').addEventListener('click', start);
  function goHome() {
    run = null;
    busy = false;
    $('busy').hidden = true;
    show('home');
  }
  $('toHome').addEventListener('click', goHome);
  $('quit').addEventListener('click', goHome);

  /* ---------- first paint ---------- */
  const saved = load();
  if (Sim.LEVELS[saved.level]) $('lv-' + saved.level).checked = true;
  $('skip').checked = saved.skip === true;
  drawPast();
}
