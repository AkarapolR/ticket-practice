/* Practice page that behaves like a ticket shop: the seat map is a snapshot, every click asks the "server",
   and a refresh (F5) loads a new snapshot while the sale keeps going. The server is simulated in sim.js. */
{
  const $ = id => document.getElementById(id);
  const ROUND = 'booking-round-v1';     // sessionStorage: the round being played, so F5 can continue it
  const RESULTS = 'booking-results-v1'; // localStorage: past results
  const HOLD = 180, MAX_SEATS = 4; // seconds to fill in the names and pay. Made-up number.
  const LIMIT = 20, WINDOW = 10, PAUSE = 15; // more than 20 requests in 10 s = a 15 s pause. Made-up numbers.
  const DATES = { 13: 'Sat 13 Feb 2027 19:00', 14: 'Sun 14 Feb 2027 19:00' };
  const TAKEN = 'ที่นั่งถูกเลือกแล้ว กรุณาเลือกที่นั่งใหม่ / The selected seat is not available. Please select new seat.';
  const AISLE_SIDE = { E3J: 'ซ้ายสุด', E3K: 'ขวาสุด' };
  const IN_ROUND = ['event', 'queue', 'zones', 'seats', 'pay', 'blocked'];

  const now = () => Date.now() / 1000;
  const between = (a, b) => a + Math.random() * (b - a);
  const num = n => Math.round(n).toLocaleString('en-US');
  const clock = s => Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0');

  let round = null;      // saved after every change
  let sale = null;       // rebuilt from round.seed
  let picked = [];       // seats ticked on this map
  let visit = 0;         // goes up on every page change, so late answers from an old page are ignored
  let seen = [];         // live mode: last known state of each seat on this map
  let loadedAt = 0;      // when the map or the free-seat list was last loaded. Seats let go after that do not show yet.
  const asking = new Set();
  const FREE = 0, HELD = 1, SOLD = 2;

  const read = (store, key) => { try { return JSON.parse(store.getItem(key)); } catch { return null; } };
  const write = (store, key, value) => { try { store.setItem(key, JSON.stringify(value)); } catch { /* private mode */ } };
  const save = () => write(sessionStorage, ROUND, round);
  const sinceOpen = () => now() - round.openAt;
  const zone = () => sale.zones.get(round.zone);
  const seatName = s => String.fromCharCode(65 + Sim.rowOf(zone(), s)) + String(s % zone().cols + 1).padStart(2, '0');
  const seatButton = s => $('grid').querySelector(`[data-seat="${s}"]`);

  function show(name) {
    visit++;
    asking.clear();
    $('busy').hidden = true;
    for (const d of document.querySelectorAll('dialog[open]')) d.close();
    for (const s of document.querySelectorAll('main > section')) s.hidden = s.id !== name;
    $('quit').hidden = $('stripRound').hidden = !IN_ROUND.includes(name);
    $('goal').textContent = !round ? '' : `เป้า ${round.want} ที่` + (!round.aisle ? ''
      : name === 'seats' && AISLE_SIDE[round.zone] ? ` ${AISLE_SIDE[round.zone]}ของแถว` : ' E3J ซ้ายสุด หรือ E3K ขวาสุด');
    $('bar').hidden = !['zones', 'seats', 'pay'].includes(name);
    if (round && name !== 'blocked') { round.view = name; save(); }
    scrollTo(0, 0);
    const h = $(name).querySelector('h1,h2');
    h.tabIndex = -1;
    h.focus({ preventScroll: true });
  }

  function message(text) {
    $('messageText').textContent = text;
    if (!$('message').open) $('message').showModal(); // ESC closes it
  }

  /* ---------- the pretend server ---------- */
  // Counts one request. Returns false when there were too many and the visitor is paused.
  function allowed() {
    const t = now();
    round.requests = [...round.requests.filter(x => t - x < WINDOW), t];
    if (round.requests.length <= LIMIT) { save(); return true; }
    round.requests = [];
    round.blocks++;
    round.blockedUntil = t + PAUSE;
    save();
    show('blocked');
    return false;
  }
  // Sends one request and runs `then` when the answer arrives. With a text, the page is covered meanwhile.
  function ask(text, seconds, then) {
    if (!allowed()) return;
    const from = visit;
    if (text) { $('busyText').textContent = text; $('busy').hidden = false; }
    setTimeout(() => {
      if (visit !== from) return;
      if (text) $('busy').hidden = true;
      then();
    }, seconds * 1000);
  }

  /* ---------- a round ---------- */
  function start({ level, want, skip, late, aisle, live }) {
    const seed = Math.floor(Math.random() * 2 ** 31);
    sale = Sim.createTimeline(level, seed, aisle ? want : 0);
    round = {
      level, want, skip, late, aisle, live, seed, view: 'event', date: '13', zone: null, queue: null, held: null, securedAt: null,
      // late = 20 s before the first wave of unpaid seats; skipping the queue = as if you had a good place in it
      openAt: late ? now() - (Sim.WAVE - 20) : skip ? now() - sale.sellOut * 0.06 : now() + 5,
      requests: [], blockedUntil: 0, hits: 0, reloads: 0, blocks: 0,
      lookFrom: null, foundIn: null, // aisle goal: when E3J or E3K first opened, and seconds until the first click on an aisle seat
    };
    show('event');
    tick();
  }

  function joinQueue(place) {
    round.queue = { place, from: now(), seconds: (4 + place / 2000) * Math.sqrt(sale.sellOut / 120) };
    show('queue');
  }

  function openZones() {
    $('round').value = round.date;
    show('zones');
  }

  // The map also shows seats that others have locked but not paid for, so a free-looking seat can be taken.
  function openSeats() {
    const z = zone(), at = loadedAt = sinceOpen();
    const prices = [...new Set([z.price, Sim.priceOf(z, z.soldAt.length - 1)])];
    $('legend').innerHTML = prices.map(p => `<span class="c${p}"><i style="background:var(--c)"></i>${num(p)}</span>`).join('')
      + (round.live ? '<span><i class="other"></i>คนอื่นกำลังเลือก</span>' : '')
      + '<span><i class="yes">✓</i>ที่นั่งที่เลือก</span><span><i class="no"></i>ที่นั่งไม่ว่าง</span>';
    let html = '';
    for (let s = 0; s < z.soldAt.length; s++) {
      if (s % z.cols === 0) html += `<span>${seatName(s)[0]}</span>`;
      const gone = !Sim.looksFree(z, s, at);
      html += `<button class="seat c${Sim.priceOf(z, s)}${gone ? ' x' : ''}" data-seat="${s}" aria-label="${seatName(s)}${gone ? ' ไม่ว่าง' : ''}">${seatName(s).slice(1)}</button>`;
    }
    $('grid').style.setProperty('--cols', z.cols);
    $('grid').innerHTML = html;
    $('seatRound').textContent = $('bRound').textContent = DATES[round.date];
    $('bZone').textContent = z.id;
    for (const g of $('mini').querySelectorAll('.z')) g.classList.toggle('on', g.dataset.zone === z.id);
    picked = [];
    seen = [];
    if (round.live) drawLive();
    drawPicked();
    if (AISLE_SIDE[z.id]) round.lookFrom ??= now();
    show('seats');
    $('gridBox').scrollLeft = ($('grid').offsetWidth - $('gridBox').clientWidth) / 2;
  }

  function drawPicked() {
    for (const b of $('grid').querySelectorAll('.me')) { b.classList.remove('me'); b.textContent = seatName(+b.dataset.seat).slice(1); }
    for (const s of picked) { const b = seatButton(s); b.classList.add('me'); b.textContent = '✓'; }
    $('bPrice').textContent = picked.length ? num(Sim.priceOf(zone(), picked[0])) : '-';
    $('bCount').textContent = picked.length || '-';
    $('bSeats').textContent = picked.map(seatName).join(', ') || '-';
  }

  // Live mode: repaint the seats that other buyers chose, paid for or changed their mind about since the last tick.
  // An unpaid seat that is let go looks no different until F5: only clicking it again tells.
  function drawLive() {
    const z = zone(), t = sinceOpen(), first = !seen.length, lost = [];
    $('grid').querySelectorAll('.seat').forEach((b, s) => {
      const unseen = t >= z.backFrom[s] && loadedAt < z.backFrom[s];
      const state = Sim.isFree(z, s, t) && !unseen ? FREE : Sim.looksFree(z, s, t, loadedAt) || Sim.isTried(z, s, t) ? HELD : SOLD;
      if (state === seen[s]) return;
      seen[s] = state;
      b.classList.toggle('held', state === HELD);
      b.classList.toggle('x', state === SOLD);
      b.classList.toggle('flash', !first && state !== SOLD);
      b.setAttribute('aria-label', seatName(s) + ['', ' คนอื่นกำลังเลือก', ' ไม่ว่าง'][state]);
      if (state !== FREE && picked.includes(s)) lost.push(s);
    });
    if (lost.length && $('busy').hidden) { markGone(lost); message(TAKEN); }
  }

  function markGone(seats) {
    round.hits++;
    save();
    if (!round.live) for (const s of seats) { // live mode paints seats itself
      seatButton(s).classList.add('x', 'retry'); // crossed out, but can be clicked again: it may be let go at any time
      seatButton(s).setAttribute('aria-label', seatName(s) + ' มีคนเลือกแล้ว กดซ้ำได้');
    }
    picked = picked.filter(s => !seats.includes(s));
    drawPicked();
  }

  function pickSeat(s) {
    if (asking.has(s) || seatButton(s).matches('.x:not(.retry)')) return;
    if (picked.includes(s)) { picked = picked.filter(x => x !== s); return drawPicked(); }
    const others = [...picked, ...asking];
    if (others.length >= MAX_SEATS) return message(`สามารถจองได้สูงสุด ${MAX_SEATS} ใบต่อครั้ง`);
    if (others.some(x => Sim.priceOf(zone(), x) !== Sim.priceOf(zone(), s))) return message('กรุณาเลือกที่นั่งราคาเดียวกัน');
    if (round.aisle && round.foundIn === null && Sim.aisleSeats(zone(), round.want).flat().includes(s)) round.foundIn = now() - round.lookFrom;
    ask('', between(0.12, 0.4), () => {
      asking.delete(s);
      seatButton(s).classList.remove('ask');
      if (Sim.isFree(zone(), s, sinceOpen())) {
        if (!round.live) seatButton(s).classList.remove('x', 'retry');
        picked = [...picked, s].sort((a, b) => a - b);
        return drawPicked();
      }
      markGone([s]);
      message(TAKEN);
    });
    if (round.view === 'seats' && $('blocked').hidden) { asking.add(s); seatButton(s).classList.add('ask'); }
  }

  function confirmSeats() {
    if (!picked.length) return message('กรุณาเลือกที่นั่ง');
    ask('กำลังจองที่นั่ง', between(0.7, 1.4), () => {
      const lost = picked.filter(s => !Sim.isFree(zone(), s, sinceOpen()));
      if (lost.length) {
        markGone(lost);
        return message(TAKEN);
      }
      round.held = { seats: picked, until: now() + HOLD };
      round.securedAt = sinceOpen();
      openPay();
    });
  }

  function openPay() {
    const { seats } = round.held, each = Sim.priceOf(zone(), seats[0]);
    const lines = [['รอบการแสดง', DATES[round.date]], ['โซนที่นั่ง', round.zone], ['เลขที่นั่ง', seats.map(seatName).join(', ')],
      ['ราคาบัตร', `${num(each)} x ${seats.length}`], ['รวมค่าออกบัตรใบละ 30', num((each + Sim.FEE) * seats.length) + ' บาท']];
    $('bill').innerHTML = rows(lines);
    drawHolders();
    show('pay');
  }

  function drawHolders() {
    $('peopleError').textContent = '';
    $('holders').innerHTML = round.held.seats.map(s => `<fieldset><legend>ที่นั่ง ${seatName(s)}</legend>
      <label><span>ชื่อและนามสกุล</span><input autocomplete="off" autocapitalize="words" spellcheck="false"></label></fieldset>`).join('');
  }

  // Only checks that the boxes are filled in. What was typed is never saved or sent.
  function pay() {
    const inputs = [...$('holders').querySelectorAll('input')], wrong = inputs.filter(i => !i.value.trim());
    for (const i of inputs) i.setAttribute('aria-invalid', wrong.includes(i));
    $('peopleError').textContent = wrong.length ? 'กรอกชื่อให้ครบทุกช่อง' : '';
    if (wrong.length) return wrong[0].focus();
    round.filledIn = now() - (round.held.until - HOLD);
    ask('กำลังจ่ายเงินจำลอง', 1.5, () => finish(true));
  }
  const rows = list => list.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('');

  function giveBack(text) {
    round.held = round.securedAt = null;
    openZones();
    if (text) message(text);
  }

  function finish(paid) {
    const seats = paid ? round.held.seats : [], z = zone();
    const wrong = paid ? Sim.problems(round.date, z, seats, round.want) : [], ok = paid && !wrong.length;
    const why = { date: 'ผิดรอบ ต้องเป็นเสาร์ 13 ก.พ.', price: 'ราคาไม่ใช่ 1,500', count: `ได้ ${seats.length} ที่ แต่ตั้งเป้าไว้ ${round.want} ที่`, apart: 'ที่นั่งไม่ติดกันในแถวเดียว' };
    const got = round.want === 1 ? 'ได้ 1 ที่' : `ได้ ${round.want} ที่ติดกัน`;
    const onAisle = ok && Sim.onAisle(z, seats);
    const edge = seats.some(s => s % z.cols === 0 || s % z.cols === z.cols - 1);
    const otherAisle = ok && edge && !onAisle;
    const fromDrop = seats.some(s => round.securedAt >= z.backFrom[s]);
    $('verdict').textContent = ok && round.aisle ? `${onAisle ? `${got} ริมทางเดินกลาง` : otherAisle ? `${got} ริมทางเดิน แต่ไม่ใช่ฝั่งกลาง` : `${got} แต่ไม่ติดทางเดิน`} ใน ${clock(round.securedAt)} นาที`
      : ok ? `${got} ใน ${clock(round.securedAt)} นาที` : paid ? 'ได้บัตร แต่ไม่ตรงเป้าหมาย' : 'หมดเวลา ไม่ได้บัตรรอบนี้';
    $('advice').textContent = wrong.length ? wrong.map(w => why[w]).join(' และ ')
      : round.blocks ? 'โดนพักการใช้งาน ลองกดให้ช้าลง ไม่เกินวินาทีละครั้ง'
        : ok && round.aisle && !onAisle ? 'ได้บัตรแล้ว ถือว่าใช้ได้ รอบหน้าลองไล่ริมให้ครบ 2 โซนก่อนค่อยเอาคู่อื่น'
        : !paid ? 'พอบัตรหมด รอให้ครบ 3 นาที โหลด "ที่นั่งว่าง" ใหม่ทันที แล้วเข้าโซน 1,500 ที่เลขมากสุด หาคู่ที่ติดกัน'
          : fromDrop ? 'ได้ที่นั่งที่เพิ่งหลุด จับจังหวะ 3 นาทีถูกแล้ว'
          : round.hits > 5 ? 'กดเจอที่ที่มีคนเลือกแล้วหลายครั้ง ถ้าเข้าโซนได้เร็ว ให้เริ่มจากแถวหลังก่อน' : 'ดีมาก ลองเพิ่มความเร็วอีกระดับ';
    $('stats').innerHTML = rows([
      ...(paid ? [['ที่นั่ง', `${round.zone} ${seats.map(seatName).join(', ')}`], ['ติดทางเดิน', Sim.onAisle(z, seats) ? 'ใช่ ฝั่งกลาง' : edge ? 'ใช่ ฝั่งอื่น' : 'ไม่ใช่'], ['เป็นที่นั่งหลุด', fromDrop ? 'ใช่' : 'ไม่ใช่'], ['กรอกชื่อ', Math.round(round.filledIn) + ' วินาที']] : []),
      ...(round.aisle ? [['เปิดผังจนกดที่ริมครั้งแรก', round.foundIn === null ? 'ยังไม่ได้กด' : round.foundIn.toFixed(1) + ' วินาที']] : []),
      ['เจอที่นั่งที่มีคนเลือกแล้ว', round.hits + ' ครั้ง'], ['กด F5', round.reloads + ' ครั้ง'], ['โดนพักการใช้งาน', round.blocks + ' ครั้ง'],
    ]);
    write(localStorage, RESULTS, [{ ok, level: round.level, secs: round.securedAt, aisle: round.aisle, onAisle, otherAisle, foundIn: round.foundIn }, ...(read(localStorage, RESULTS) || [])].slice(0, 50));
    const setup = round;
    endRound();
    $('again').onclick = () => start(setup);
    show('done');
  }

  function endRound() {
    round = null;
    try { sessionStorage.removeItem(ROUND); } catch { /* private mode */ }
  }

  function goHome() {
    endRound();
    const past = read(localStorage, RESULTS) || [], won = past.filter(p => p.ok);
    $('past').hidden = !past.length;
    $('past').textContent = `ได้ตามเป้า ${won.length} จาก ${past.length} รอบ` + (won.length ? ` เร็วสุด ${clock(Math.min(...won.map(p => p.secs)))} นาที` : '');
    const goal = past.filter(p => p.aisle), found = goal.filter(p => p.foundIn != null).map(p => p.foundIn);
    $('pastAisle').hidden = !goal.length;
    $('pastAisle').textContent = `โหมดริมทางเดิน ${goal.length} รอบ: ริมฝั่งกลาง ${goal.filter(p => p.onAisle).length} ริมฝั่งอื่น ${goal.filter(p => p.otherAisle).length} ไม่ติดทางเดิน ${goal.filter(p => p.ok && !p.onAisle && !p.otherAisle).length}`
      + (found.length ? ` หาที่ริมเจอเร็วสุด ${Math.min(...found).toFixed(1)} วินาที` : '');
    show('home');
  }

  function loadAvail() {
    loadedAt = sinceOpen();
    drawAvail();
  }
  // The rows are made once and only the numbers change, so a number can be clicked while it is being updated.
  function drawAvail() {
    const t = Math.max(0, sinceOpen());
    for (const b of $('availRows').querySelectorAll('button')) {
      const n = Sim.countShown(sale.zones.get(b.dataset.zone), t, loadedAt);
      b.textContent = n;
      b.disabled = !n;
      b.setAttribute('aria-label', `${b.dataset.zone} ว่าง ${n} ที่`);
    }
  }

  /* ---------- clock ---------- */
  function tick() {
    if (!round) return;
    const t = now(), open = sinceOpen();
    $('clock').textContent = clock(Math.max(0, open));
    if (!$('blocked').hidden) {
      const left = Math.ceil(round.blockedUntil - t);
      $('unblock').textContent = Math.max(0, left);
      $('reload').disabled = left > 0;
      $('blockTip').textContent = left > 0 ? 'ถ้ารีเฟรชตอนนี้ เวลาจะเริ่มนับใหม่' : 'กด F5 หรือปุ่มนี้เพื่อกลับเข้าไป';
    } else if (round.view === 'event') {
      $('opens').textContent = open < 0 ? `เปิดขายในอีก ${Math.ceil(-open)} วินาที` : 'เปิดขายแล้ว';
      for (const b of document.querySelectorAll('[data-date]')) b.disabled = open < 0;
    } else if (round.view === 'queue') {
      const done = (t - round.queue.from) / round.queue.seconds;
      $('pos').textContent = num(Math.max(0, round.queue.place * (1 - done)));
      $('posBar').style.width = Math.min(1, done) * 100 + '%';
      if (done >= 1) openZones();
    } else if (round.view === 'zones' && round.live && $('avail').open) {
      drawAvail();
    } else if (round.view === 'seats' && round.live) {
      drawLive();
    } else if (round.view === 'pay' && $('busy').hidden) {
      const left = round.held.until - t;
      $('hold').textContent = clock(Math.max(0, left));
      if (left <= 0) giveBack('หมดเวลาชำระเงิน ที่นั่งถูกปล่อยแล้ว');
    }
    if (open > sale.endsAt && !round.held) finish(false);
  }
  setInterval(tick, 200);

  /* ---------- buttons ---------- */
  $('setup').addEventListener('submit', e => {
    e.preventDefault();
    const chosen = name => document.querySelector(`[name=${name}]:checked`).value;
    start({ level: chosen('level'), want: Number(chosen('want')), skip: $('skip').checked, late: $('late').checked, aisle: $('aisle').checked, live: $('live').checked });
  });
  $('event').addEventListener('click', e => {
    const b = e.target.closest('[data-date]');
    if (!b) return;
    round.date = b.dataset.date;
    if (round.skip || round.late) openZones(); else joinQueue(between(2000, 18000));
  });
  $('round').addEventListener('change', () => { round.date = $('round').value; save(); });
  // A zone on the plan and a green number in the free-seat list both lead straight to the seats.
  function enterZone(e) {
    const z = e.target.closest('[data-zone]');
    if (!z) return;
    $('avail').close();
    ask('กำลังโหลดผังที่นั่ง', between(0.4, 1), () => { round.zone = z.dataset.zone; openSeats(); });
  }
  $('plan').addEventListener('click', enterZone);
  $('availRows').addEventListener('click', enterZone);
  $('grid').addEventListener('click', e => {
    const b = e.target.closest('.seat');
    if (b) pickSeat(Number(b.dataset.seat));
  });
  $('confirm').addEventListener('click', confirmSeats);
  $('back').addEventListener('click', openZones);
  $('openAvail').addEventListener('click', () => ask('กำลังโหลด', between(0.2, 0.6), () => { loadAvail(); $('avail').showModal(); }));
  $('availReload').addEventListener('click', () => ask('', between(0.2, 0.6), loadAvail));
  $('people').addEventListener('submit', e => { e.preventDefault(); pay(); });
  $('redo').addEventListener('click', () => giveBack());
  $('reload').addEventListener('click', () => location.reload());
  $('quit').addEventListener('click', goHome);

  /* ---------- page load, also after F5 ---------- */
  const priceTag = p => `<i style="background:var(--p${p})"></i>${num(p)}`;
  $('availRows').innerHTML = [...Sim.ZONES].sort((a, b) => a.id.localeCompare(b.id)).map(z => `<tr><td>${z.id}</td>
    <td>${[z.price, ...(z.cheapFrom < z.rows ? [Sim.priceOf(z, z.cheapFrom * z.cols)] : [])].map(priceTag).join('<br>')}</td>
    <td><button data-zone="${z.id}"></button></td></tr>`).join('');
  $('plan').innerHTML = $('mini').innerHTML = planSvg;
  $('prices').innerHTML = '<li>ราคาบัตร</li>' + [4000, 3000, 2500, 2000, 1500, 1200, 900].map(p => `<li><i style="background:var(--p${p})"></i><span>${num(p)}</span></li>`).join('');

  function resume() {
    round.want ??= 2; // a round saved before this choice existed
    sale = Sim.createTimeline(round.level, round.seed, round.aisle ? round.want : 0);
    round.reloads++;
    if (round.blockedUntil > now()) { round.blockedUntil = now() + PAUSE; save(); return show('blocked'); }
    if (!allowed()) return;
    if (round.view === 'queue') return joinQueue(20000); // a refresh sends you to the back
    if (round.view === 'seats') return openSeats();
    if (round.view === 'pay') return openPay();
    if (round.view === 'zones') return openZones();
    show('event');
  }
  round = read(sessionStorage, ROUND);
  if (round) { resume(); tick(); } else goHome();
}
