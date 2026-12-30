const mic =
  '<svg viewBox="0 0 24 24" width="22" height="22" stroke="currentColor" stroke-width="1.8" fill="none" stroke-linecap="round" aria-hidden="true"><rect x="9" y="2" width="6" height="13" rx="3"/><path d="M5 10v2a7 7 0 0 0 14 0v-2M12 19v3M9 22h6"/></svg>';
export function layout() {
  const action = (a, label, cls = "") =>
    '<button type="button" class="' +
    cls +
    '" data-act="' +
    a +
    '">' +
    label +
    "</button>";
  return '<div class="concept c13">' + atlas(action) + "</div>";
}
// A fixed orthographic view centred on the western Pacific. No map requests.
let sky;
function atlasSky() {
  if (sky) return sky;
  const land = [
    [
      [112, -22],
      [115, -34],
      [123, -34],
      [131, -31],
      [137, -35],
      [141, -39],
      [150, -37],
      [154, -27],
      [149, -20],
      [143, -10],
      [141, -18],
      [136, -12],
      [130, -12],
      [127, -16],
      [122, -14],
      [120, -19],
    ],
    [
      [144, -41],
      [149, -41],
      [147, -44],
    ],
    [
      [96, 7],
      [100, 17],
      [95, 23],
      [85, 20],
      [77, 7],
      [67, 24],
      [46, 28],
      [43, 60],
      [100, 78],
      [136, 72],
      [157, 70],
      [180, 66],
      [191, 66],
      [180, 61],
      [164, 60],
      [157, 50],
      [160, 61],
      [140, 55],
      [140, 43],
      [130, 41],
      [129, 34],
      [124, 38],
      [121, 30],
      [117, 23],
      [109, 22],
      [108, 17],
      [109, 11],
      [105, 9],
      [102, 14],
      [104, 2],
    ],
    [
      [95, 5],
      [106, -6],
      [114, -8],
      [106, -8],
      [99, -3],
    ],
    [
      [109, 1],
      [118, 7],
      [119, -4],
      [112, -4],
    ],
    [
      [120, 18],
      [124, 17],
      [126, 6],
      [123, 7],
    ],
    [
      [119, 1],
      [125, 2],
      [122, -5],
    ],
    [
      [130, -1],
      [142, -2],
      [151, -10],
      [140, -8],
    ],
    [
      [130, 31],
      [142, 42],
      [145, 44],
      [144, 39],
      [137, 34],
    ],
    [
      [166, -46],
      [174, -40],
      [176, -35],
      [179, -38],
      [175, -42],
      [169, -47],
    ],
  ];
  const inside = (x, y) =>
    land.some((poly) => {
      let hit = false;
      for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
        const [a, b] = poly[i],
          [c, d] = poly[j];
        if (b > y !== d > y && x < ((c - a) * (y - b)) / (d - b) + a)
          hit = !hit;
      }
      return hit;
    });
  let seed = 13;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const paths = ["", "", ""];
  const rad = Math.PI / 180;
  for (let lat = -76; lat < 78; lat += 1.55) {
    const c = Math.cos(lat * rad);
    for (let lon = 45; lon < 225; lon += 1.55 / c) {
      const x = 180 + 175 * c * Math.sin((lon - 135) * rad),
        y = 185 - 175 * Math.sin(lat * rad);
      const level = inside(lon, lat) ? (random() < 0.18 ? 2 : 1) : 0;
      if (!level && random() > 0.095) continue;
      paths[level] +=
        "M" +
        (x + random() - 0.5).toFixed(1) +
        " " +
        (y + random() - 0.5).toFixed(1) +
        "h.1";
    }
  }
  sky =
    '<svg class="sky" viewBox="0 0 360 370" aria-hidden="true" fill="none" stroke-linecap="round">' +
    paths
      .map(
        (d, i) =>
          '<path stroke="' +
          ["#346489", "#4896ba", "#bbfaff"][i] +
          '" stroke-width="' +
          [1, 1.35, 1.8][i] +
          '" d="' +
          d +
          '"/>',
      )
      .join("") +
    '<circle cx="228" cy="263" r="3" fill="#ffc783"/><circle cx="228" cy="263" r="7" stroke="#ffc783"/></svg>';
  return sky;
}
function atlas(action) {
  return (
    atlasSky() +
    action(
      "talk",
      '<span class="iris">JARVIS</span><span class="sr-atlas" aria-hidden="true">' +
        mic +
        "</span>",
      "core",
    )
  );
}
