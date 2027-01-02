/* The simulated sale: zones, seats and the other buyers.
   No page code in here, so Node can run it for testing. */
(function (root) {
  'use strict';

  // sellOut = seconds until every seat is gone. The real speed is unknown, so these numbers are made up.
  const LEVELS = {
    fast: { name: 'ไว', sellOut: 180 },
    faster: { name: 'ไวมาก', sellOut: 120 },
    brutal: { name: 'โหด', sellOut: 60 },
  };
  const TARGET = { date: '13', price: 1500 };
  const FEE = 30; // ticket issuing fee per seat, from the event page
  const FREE = 0, TAKEN = 1, MINE = 2;
  // booking.html: unpaid seats are let go together every WAVE seconds after the opening, WAVES times.
  // The rhythm comes from watching one real sale. Nobody has announced it, so it is a guess.
  const WAVE = 180, WAVES = 4;

  const letters = (from, to) => {
    const a = from.charCodeAt(0), b = to.charCodeAt(0), step = a <= b ? 1 : -1;
    return Array.from({ length: Math.abs(b - a) + 1 }, (_, i) => String.fromCharCode(a + i * step));
  };
  const some = (prefix, from, to, price) => letters(from, to).map(l => ({ id: prefix + l, price }));

  // Zone names and prices read from the published plan.
  // Each ring runs from the left of the stage, round the bottom, to the right of the stage.
  const PLAN = [
    [...some('S1', 'H', 'H', 900), ...some('S1', 'G', 'F', 1500), ...some('S1', 'E', 'B', 2000),
      ...some('E1', 'S', 'N', 3000), ...some('E1', 'M', 'G', 4000), ...some('E1', 'F', 'A', 3000),
      ...some('N1', 'K', 'H', 2000), ...some('N1', 'G', 'F', 1500), ...some('N1', 'E', 'E', 900)],
    [...some('S2', 'E', 'A', 1500), ...some('E2', 'V', 'Q', 2000), ...some('E2', 'P', 'G', 2500),
      ...some('E2', 'F', 'A', 2000), ...some('N2', 'L', 'H', 1500)],
    some('E3', 'T', 'A', 1500),
  ];
  const SPLIT = /^E3[G-N]$/; // these zones sell their back rows at 1,200

  // heat: 0 = nobody wants it, 1 = everybody does. Zones facing the stage are hotter.
  const ZONES = PLAN.flatMap((ring, r) => ring.map((z, i) => {
    const mid = (ring.length - 1) / 2, off = Math.abs(i - mid) / mid, top = r === 2;
    return {
      ...z, ring: r, at: i,
      rows: top ? 12 : 10, cols: top ? 18 : 14,
      cheapFrom: SPLIT.test(z.id) ? 8 : Infinity,
      heat: top ? 1 - 0.85 * off : 0.9 - 0.6 * off,
    };
  }));

  const rowOf = (z, seat) => Math.floor(seat / z.cols);
  const priceOf = (z, seat) => (rowOf(z, seat) >= z.cheapFrom ? 1200 : z.price);

  // How much people like a group of seats inside its zone: next to an aisle first, then the front rows.
  const appeal = (z, seat, size = 1) => {
    const col = seat % z.cols, toAisle = Math.min(col, z.cols - col - size);
    return 0.6 / (1 + toAisle) + 0.4 * (1 - rowOf(z, seat) / (z.rows - 1));
  };
  const ANYWHERE = 0.3; // share of buyers who take whatever they hit. Made-up number.

  // The order in which other buyers empty a zone, in groups of 1 to 4 neighbouring seats.
  function buyingOrder(z, rng) {
    const free = new Uint8Array(z.rows * z.cols).fill(1), order = [];
    const starts = size => {
      const list = [];
      for (let s = 0; s < free.length; s++) {
        if (s % z.cols + size > z.cols) continue;
        let ok = true;
        for (let k = 0; k < size; k++) ok = ok && free[s + k] === 1;
        if (ok) list.push(s);
      }
      return list;
    };
    while (order.length < free.length) {
      const roll = rng();
      let size = roll < 0.12 ? 1 : roll < 0.62 ? 2 : roll < 0.75 ? 3 : 4;
      let from = starts(size);
      while (!from.length) from = starts(--size);
      let best = from[0], score = -1;
      const looks = rng() < ANYWHERE ? 1 : 12; // how many places this buyer compares
      for (let i = 0; i < looks; i++) {
        const s = from[Math.floor(rng() * from.length)], a = appeal(z, s, size);
        if (a > score) { score = a; best = s; }
      }
      for (let k = 0; k < size; k++) { free[best + k] = 0; order.push(best + k); }
    }
    return order;
  }

  function createSale(level, rng = Math.random) {
    const { sellOut } = LEVELS[level], zones = new Map();
    for (const z of ZONES) {
      zones.set(z.id, {
        ...z, order: buyingOrder(z, rng), next: 0,
        state: new Uint8Array(z.rows * z.cols),
        emptyAt: sellOut * (1 - 0.6 * z.heat), // hot zones sell out first
      });
    }
    return { sellOut, zones };
  }

  // Random numbers that repeat for the same seed, so a page refresh can rebuild the same sale.
  const seeded = seed => () => {
    seed = seed + 0x6D2B79F5 | 0;
    let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };

  // The whole sale worked out in advance. Another buyer locks a seat first (soldAt) and pays later, and the map
  // keeps showing the seat as free until then (shownUntil). Some buyers never pay: their seat is let go in one of
  // the waves and is really free again only between backFrom and backUntil.
  // Used by booking.html, where the page only learns about seats by asking.
  function createTimeline(level, seed, aisle = 0) { // aisle: how many seats an aisle goal needs, 0 = no such goal
    const { sellOut } = LEVELS[level], endsAt = WAVE * WAVES + 45, rng = seeded(seed), zones = new Map();
    for (const z of ZONES) {
      const order = buyingOrder(z, rng), n = order.length, emptyAt = sellOut * (1 - 0.6 * z.heat);
      const soldAt = new Float64Array(n), backFrom = new Float64Array(n).fill(Infinity), backUntil = new Float64Array(n);
      const shownUntil = new Float64Array(n), hiddenFrom = new Float64Array(n).fill(Infinity);
      const triedFrom = new Float64Array(n).fill(Infinity), triedUntil = new Float64Array(n);
      order.forEach((s, i) => {
        soldAt[s] = emptyAt * (1 - Math.pow(1 - (i + 1) / n, 2 / 3)); // soldShare turned round
        shownUntil[s] = soldAt[s] + 2 + 8 * rng();
      });
      // Buyers who choose seats, change their mind and let go a few seconds later. This makes the free count go up again.
      for (let i = 0; i + 1 < n; i += 2) {
        const seats = [order[i], order[i + 1]], last = Math.min(...seats.map(s => soldAt[s])) - 1;
        if (last < 4 || rng() > 0.9) continue;
        const from = last * Math.sqrt(rng()), until = Math.min(last, from + 3 + 7 * rng());
        for (const s of seats) { triedFrom[s] = from; triedUntil[s] = until; }
      }
      // Aisle practice: far more unpaid seats on the aisle than in a normal round, so there is something to hunt.
      const aimed = aisle ? aisleSeats(z, aisle).flat() : [];
      // Every seat is let go on its own, so two neighbours in the same wave are luck. Each wave is smaller than the last.
      for (let k = 0; k < WAVES; k++) for (let s = 0; s < n; s++) {
        const wave = WAVE * (k + 1), share = (aimed.includes(s) ? 0.3 : 0.035) * 0.6 ** k;
        if (rng() > share || backFrom[s] < Infinity || soldAt[s] > wave - 30) continue;
        backFrom[s] = wave + 3 * rng();
        // Others hunt for these seats too, faster in hot zones and at the harder levels.
        backUntil[s] = backFrom[s] + (3 + 3 * (1 - z.heat) + 12 * rng() ** 2) * sellOut / 120;
        if (rng() < 0.8) hiddenFrom[s] = shownUntil[s]; // most leave the map like a paid seat until they are let go
        shownUntil[s] = backUntil[s] + 2 + 8 * rng();
      }
      zones.set(z.id, { ...z, soldAt, backFrom, backUntil, shownUntil, hiddenFrom, triedFrom, triedUntil });
    }
    return { sellOut, endsAt, zones };
  }
  // Per row, the `want` seats next to the middle aisle between E3K and E3J, at the target price. Stage at the top.
  function aisleSeats(z, want) {
    const from = { E3J: 0, E3K: z.cols - want }[z.id], list = [];
    if (from === undefined) return list;
    for (let r = 0; r < z.rows && r < z.cheapFrom; r++) list.push(Array.from({ length: want }, (_, i) => r * z.cols + from + i));
    return list;
  }
  const onAisle = (z, seats) => aisleSeats(z, seats.length).some(group => group.every(s => seats.includes(s)));
  const isTried = (z, seat, t) => t >= z.triedFrom[seat] && t < z.triedUntil[seat];
  const isFree = (z, seat, t) => (t < z.soldAt[seat] && !isTried(z, seat, t)) || (t >= z.backFrom[seat] && t < z.backUntil[seat]);
  // What the map and the list of free seats show at second t. A seat let go after the last load does not show yet.
  const looksFree = (z, seat, t, loaded = t) =>
    t < z.shownUntil[seat] && !isTried(z, seat, t) && !(t >= z.hiddenFrom[seat] && loaded < z.backFrom[seat]);
  const countShown = (z, t, loaded) => z.soldAt.reduce((n, _, seat) => n + looksFree(z, seat, t, loaded), 0);

  // Quick at first, slower near the end.
  const soldShare = x => (x >= 1 ? 1 : 1 - Math.pow(1 - x, 1.5));

  // Move the sale to second t. Returns the seats just taken in the zone being watched.
  function advance(sale, t, watch) {
    const fresh = [];
    for (const z of sale.zones.values()) {
      const goal = Math.floor(z.order.length * soldShare(t / z.emptyAt));
      while (z.next < goal) {
        const s = z.order[z.next++];
        if (z.state[s] !== FREE) continue;
        z.state[s] = TAKEN;
        if (z.id === watch) fresh.push(s);
      }
    }
    return fresh;
  }

  // Someone else may confirm the very seats you have clicked but not confirmed. Good seats go sooner.
  function rush(sale, id, seats, dt, rng = Math.random) {
    const z = sale.zones.get(id);
    return seats.filter(s => {
      const perSecond = (0.02 + 0.1 * z.heat * appeal(z, s)) * 120 / sale.sellOut;
      if (z.state[s] !== FREE || rng() > perSecond * dt) return false;
      z.state[s] = TAKEN;
      return true;
    });
  }

  const hold = (z, seats) => seats.forEach(s => { z.state[s] = MINE; });
  // Seats you give back are bought by someone else soon after.
  const release = (z, seats) => {
    seats.forEach(s => { z.state[s] = FREE; });
    z.order.splice(z.next, 0, ...seats);
  };

  // How many pairs of neighbours are still for sale at this price.
  function pairsLeft(z, price) {
    let pairs = 0;
    for (let r = 0; r < z.rows; r++) {
      if (priceOf(z, r * z.cols) !== price) continue;
      for (let c = 0, run = 0; c < z.cols; c++) {
        run = z.state[r * z.cols + c] === FREE ? run + 1 : 0;
        if (run === 2) { pairs++; run = 0; }
      }
    }
    return pairs;
  }
  // Share of seats still for sale, 0 to 1. With a price, only seats at that price count.
  function freeShare(z, price) {
    let free = 0, all = 0;
    z.state.forEach((s, seat) => {
      if (price && priceOf(z, seat) !== price) return;
      all++;
      if (s === FREE) free++;
    });
    return free / all;
  }

  // Side by side in one row. One seat on its own counts too.
  const together = (z, seats) => {
    const sorted = [...seats].sort((a, b) => a - b);
    return sorted.every((s, i) => s === sorted[0] + i && rowOf(z, s) === rowOf(z, sorted[0]));
  };
  const adjacent = (z, seats) => seats.length === 2 && together(z, seats);

  // What is wrong with a purchase, compared with the goal. Empty list = exactly what you wanted.
  function problems(date, z, seats, want = 2) {
    const list = [];
    if (date !== TARGET.date) list.push('date');
    if (seats.some(s => priceOf(z, s) !== TARGET.price)) list.push('price');
    if (seats.length !== want) list.push('count');
    if (!together(z, seats)) list.push('apart');
    return list;
  }

  const Sim = {
    LEVELS, TARGET, FEE, FREE, WAVE, PLAN, ZONES,
    createSale, advance, rush, hold, release,
    createTimeline, isFree, isTried, looksFree, countShown, aisleSeats, onAisle,
    rowOf, priceOf, pairsLeft, freeShare, adjacent, problems,
  };
  if (typeof module !== 'undefined') module.exports = Sim; else root.Sim = Sim;
})(typeof self !== 'undefined' ? self : this);
