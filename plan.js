/* Draws the stadium plan. Used by both practice pages. */
const planSvg = (() => {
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
  const svg = `<svg viewBox="8 40 944 650" role="img" aria-label="ผังสนามจำลอง เวทีอยู่ด้านบน โซน E3 อยู่ด้านล่างหันเข้าหาเวที">
    <ellipse cx="480" cy="296" rx="178" ry="128" fill="var(--pitch)"/>
    <path d="M330 150V74Q480 40 630 74V150Z" fill="var(--ink)"/>
    <path d="M344 92h70v44h-70zM426 88h108v48h-108zM546 92h70v44h-70z" fill="var(--bg)" opacity=".28"/>
    <path d="M472 150h16v44a22 22 0 1 1-16 0z" fill="var(--ink)"/>
    <text x="480" y="112" fill="var(--bg)" style="font-size:24px;display:block">เวที</text>
    <text x="400" y="300" fill="#1c2b02" style="font-size:20px">ยืน A</text><text x="560" y="300" fill="#1c2b02" style="font-size:20px">ยืน B</text>
    ${Sim.ZONES.map(shape).join('')}</svg>`;
  return svg;
})();
