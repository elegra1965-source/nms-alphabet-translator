/* NMS Alphabet Translator — Portal Glyph Reader (2026-10-10)
   Reads the 12 portal glyphs from a screenshot, entirely in the browser
   (nothing is uploaded). Finds the row of 12 glyphs, matches each one
   against the 16 known portal glyph shapes, then lets the traveller check
   and fix any glyph before opening the address on the Galactic Map or
   dialling it on the Hub. Also works as a plain tap-to-dial keypad.
   Core reader: window.NMSGlyphReader.read(imageData) -> {hex, scores, boxes} */
(function () {
  "use strict";
  var HEX = "0123456789ABCDEF";
  var NAMES = ["Sunset", "Bird", "Face", "Diplo", "Eclipse", "Balloon", "Boat", "Bug",
    "Dragonfly", "Galaxy", "Voxel", "Fish", "Tent", "Rocket", "Tree", "Atlas"];
  var N = 36; // template grid size

  /* ---------------- image helpers ---------------- */
  function luminance(d, n) {
    var L = new Uint8Array(n);
    for (var i = 0, j = 0; i < n; i++, j += 4) {
      var a = d[j + 3] / 255;
      // transparent pixels count as black background
      L[i] = (0.299 * d[j] + 0.587 * d[j + 1] + 0.114 * d[j + 2]) * a | 0;
    }
    return L;
  }
  function otsu(L, idxs) {
    var h = new Float64Array(256), n = 0, i;
    if (idxs) { for (i = 0; i < idxs.length; i++) h[L[idxs[i]]]++; n = idxs.length; }
    else { for (i = 0; i < L.length; i++) h[L[i]]++; n = L.length; }
    var sum = 0; for (i = 0; i < 256; i++) sum += i * h[i];
    var sB = 0, wB = 0, best = 0, t = 128;
    for (i = 0; i < 256; i++) {
      wB += h[i]; if (!wB) continue;
      var wF = n - wB; if (!wF) break;
      sB += i * h[i];
      var mB = sB / wB, mF = (sum - sB) / wF, v = wB * wF * (mB - mF) * (mB - mF);
      if (v > best) { best = v; t = i; }
    }
    return t;
  }
  // foreground = pixels clearly brighter (or darker) than the local background
  function binarize(L, w, h, invert, t) {
    var m = new Uint8Array(w * h);
    for (var i = 0; i < m.length; i++) m[i] = invert ? (L[i] < t ? 1 : 0) : (L[i] > t ? 1 : 0);
    return m;
  }
  function components(m, w, h) {
    var lab = new Int32Array(w * h), out = [], stack = new Int32Array(w * h), id = 0;
    for (var s = 0; s < m.length; s++) {
      if (!m[s] || lab[s]) continue;
      id++; var sp = 0; stack[sp++] = s; lab[s] = id;
      var c = { id: id, x0: w, y0: h, x1: 0, y1: 0, n: 0 };
      while (sp) {
        var p = stack[--sp], x = p % w, y = (p / w) | 0;
        c.n++; if (x < c.x0) c.x0 = x; if (x > c.x1) c.x1 = x; if (y < c.y0) c.y0 = y; if (y > c.y1) c.y1 = y;
        for (var dy = -1; dy <= 1; dy++) {
          var yy = y + dy; if (yy < 0 || yy >= h) continue;
          for (var dx = -1; dx <= 1; dx++) {
            var xx = x + dx; if (xx < 0 || xx >= w) continue;
            var q = yy * w + xx; if (m[q] && !lab[q]) { lab[q] = id; stack[sp++] = q; }
          }
        }
      }
      c.w = c.x1 - c.x0 + 1; c.h = c.y1 - c.y0 + 1; c.cx = (c.x0 + c.x1) / 2; c.cy = (c.y0 + c.y1) / 2;
      out.push(c);
    }
    return { list: out, lab: lab };
  }

  /* -------- normalised feature: crop to bbox, fit in N x N keeping aspect, blur -------- */
  function feature(getPix, x0, y0, x1, y1) {
    var bw = x1 - x0 + 1, bh = y1 - y0 + 1, s = Math.max(bw, bh);
    var g = new Float32Array(N * N), cnt = new Float32Array(N * N);
    var ox = (s - bw) / 2, oy = (s - bh) / 2;
    for (var y = y0; y <= y1; y++) for (var x = x0; x <= x1; x++) {
      var gx = Math.min(N - 1, ((x - x0 + ox) / s * N) | 0), gy = Math.min(N - 1, ((y - y0 + oy) / s * N) | 0);
      g[gy * N + gx] += getPix(x, y); cnt[gy * N + gx]++;
    }
    for (var i = 0; i < g.length; i++) g[i] = cnt[i] ? g[i] / cnt[i] : 0;
    // thicken strokes so stroke width / glow differences matter less
    var b = blur(blur(g));
    var norm = 0; for (i = 0; i < b.length; i++) norm += b[i] * b[i];
    norm = Math.sqrt(norm) || 1; for (i = 0; i < b.length; i++) b[i] /= norm;
    return { v: b, aspect: bw / bh };
  }
  function blur(g) {
    var o = new Float32Array(N * N);
    for (var y = 0; y < N; y++) for (var x = 0; x < N; x++) {
      var s = 0;
      for (var dy = -1; dy <= 1; dy++) for (var dx = -1; dx <= 1; dx++) {
        var xx = x + dx, yy = y + dy; if (xx >= 0 && yy >= 0 && xx < N && yy < N) s += g[yy * N + xx];
      }
      o[y * N + x] = s / 9;
    }
    return o;
  }

  /* ---------------- templates ---------------- */
  var TPL = null;
  function loadTemplates(base) {
    if (TPL) return Promise.resolve(TPL);
    return Promise.all(HEX.split("").map(function (c) {
      return new Promise(function (res, rej) {
        var im = new Image(); im.onload = function () { res(im); }; im.onerror = rej;
        im.src = base + "g-" + c + ".png";
      });
    })).then(function (ims) {
      TPL = ims.map(function (im) {
        var cv = document.createElement("canvas"); cv.width = im.naturalWidth; cv.height = im.naturalHeight;
        var cx = cv.getContext("2d"); cx.drawImage(im, 0, 0);
        var d = cx.getImageData(0, 0, cv.width, cv.height).data, w = cv.width, h = cv.height;
        // two versions of each glyph: the crisp core, and a bolder one (glow included) for
        // camera photos where bright strokes bloom and thicken
        return [150, 60].map(function (cut) {
          var x0 = w, y0 = h, x1 = 0, y1 = 0;
          for (var y = 0; y < h; y++) for (var x = 0; x < w; x++) if (d[(y * w + x) * 4 + 3] > cut) {
            if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
          }
          return feature(function (x, y) { return d[(y * w + x) * 4 + 3] > cut ? 1 : 0; }, x0, y0, x1, y1);
        });
      });
      return TPL;
    });
  }
  function match(f) {
    var res = [];
    for (var k = 0; k < 16; k++) {
      var bestS = -1;
      for (var q = 0; q < TPL[k].length; q++) {
        var t = TPL[k][q], dot = 0;
        for (var i = 0; i < t.v.length; i++) dot += t.v[i] * f.v[i];
        var sc = dot - 0.12 * Math.abs(Math.log(f.aspect / t.aspect)) - (q ? 0.05 : 0);
        if (sc > bestS) bestS = sc;
      }
      res.push({ k: k, s: bestS });
    }
    res.sort(function (a, b) { return b.s - a.s; });
    return res;
  }

  /* ---------------- finding the row of 12 ---------------- */
  // group the components of a candidate row into glyph clusters by x overlap
  function clusters(comps, H) {
    comps = comps.slice().sort(function (a, b) { return a.x0 - b.x0; });
    var out = [];
    comps.forEach(function (c) {
      var last = out[out.length - 1];
      if (last && c.x0 - last.x1 <= Math.max(1, H * 0.06)) {
        last.items.push(c); last.x1 = Math.max(last.x1, c.x1); last.y0 = Math.min(last.y0, c.y0); last.y1 = Math.max(last.y1, c.y1);
      } else out.push({ items: [c], x0: c.x0, x1: c.x1, y0: c.y0, y1: c.y1 });
    });
    return out;
  }
  function mergeTo(cl, n) {
    cl = cl.map(function (c) { return { items: c.items.slice(), x0: c.x0, x1: c.x1, y0: c.y0, y1: c.y1 }; });
    while (cl.length > n) {
      var bi = 0, bg = Infinity;
      for (var i = 0; i < cl.length - 1; i++) {
        // prefer merging a small fragment into its neighbour
        var g = (cl[i + 1].x0 - cl[i].x1) + 0.5 * Math.min(cl[i].x1 - cl[i].x0, cl[i + 1].x1 - cl[i + 1].x0);
        if (g < bg) { bg = g; bi = i; }
      }
      var a = cl[bi], b = cl[bi + 1];
      cl.splice(bi, 2, { items: a.items.concat(b.items), x0: a.x0, x1: Math.max(a.x1, b.x1), y0: Math.min(a.y0, b.y0), y1: Math.max(a.y1, b.y1) });
    }
    return cl;
  }
  function featOf(items, lab, w, clip) {
    var ids = {}, x0 = 1e9, x1 = -1, y0 = 1e9, y1 = -1;
    items.forEach(function (c) { ids[c.id] = 1; x0 = Math.min(x0, c.x0); x1 = Math.max(x1, c.x1); y0 = Math.min(y0, c.y0); y1 = Math.max(y1, c.y1); });
    if (clip) { x0 = Math.max(x0, clip[0]); x1 = Math.min(x1, clip[1]); if (x1 <= x0) x1 = x0 + 1; }
    return { f: feature(function (x, y) { return ids[lab[y * w + x]] ? 1 : 0; }, x0, y0, x1, y1), box: [x0, y0, x1, y1] };
  }
  function scoreSet(set, lab, w) {
    // each glyph is matched as found, and again without thin lines stuck to its left/right edge
    // (a UI bracket or box side that touches the glyph); whichever matches a real glyph better wins
    var ms = [];
    set = set.map(function (g) {
      if (!g.items.length) { // an empty box in a 12-box grid: counts as a miss
        ms.push([{ k: 0, s: 0 }, { k: 0, s: 0 }]);
        return { items: [], x0: g.x0, y0: g.y0, x1: g.x1, y1: g.y1 };
      }
      var full = featOf(g.items, lab, w, g.clip), best = { m: match(full.f), box: full.box, items: g.items };
      if (g.items.length > 1) {
        var H = g.y1 - g.y0 + 1, W2 = g.x1 - g.x0 + 1;
        var keep = g.items.filter(function (c) {
          var thin = Math.min(c.w, c.h) <= Math.max(2, 0.12 * Math.max(H, W2));
          var edge = c.x0 <= g.x0 + 1 || c.x1 >= g.x1 - 1 || c.y0 <= g.y0 + 1 || c.y1 >= g.y1 - 1;
          return !(thin && edge && Math.max(c.w, c.h) > 0.5 * Math.max(H, W2));
        });
        var tries = [];
        if (keep.length && keep.length < g.items.length) tries.push(keep);
        // also try leaving out any single piece on the left/right edge (a bracket or part of a box)
        if (g.items.length <= 8) g.items.forEach(function (c) {
          if (c.x0 <= g.x0 + 1 || c.x1 >= g.x1 - 1) tries.push(g.items.filter(function (o) { return o !== c; }));
        });
        tries.forEach(function (its) {
          if (!its.length) return;
          var alt = featOf(its, lab, w, g.clip), am = match(alt.f);
          if (am[0].s > best.m[0].s + 0.03) best = { m: am, box: alt.box, items: its };
        });
      }
      ms.push(best.m);
      return { items: best.items, x0: best.box[0], y0: best.box[1], x1: best.box[2], y1: best.box[3] };
    });
    var mean = 0;
    ms.forEach(function (m) { mean += m[0].s; }); mean /= ms.length;
    // even spacing is a strong hint that this is a real glyph strip
    var cs = set.map(function (g) { return (g.x0 + g.x1) / 2; }), steps = [];
    for (var i = 1; i < cs.length; i++) steps.push(cs[i] - cs[i - 1]);
    var avg = steps.reduce(function (a, b) { return a + b; }, 0) / steps.length, dev = 0;
    steps.forEach(function (s) { dev += Math.abs(s - avg); }); dev /= steps.length * (avg || 1);
    var hs = set.map(function (g) { return g.y1 - g.y0 + 1; }), hmax = Math.max.apply(null, hs);
    return { ms: ms, mean: mean, total: mean - 0.25 * dev, set: set };
  }

  // hollow rectangles (the boxes some UIs draw round each glyph) are not glyphs
  function isFrame(c, lab, w) {
    if (c.w < 8 || c.h < 8 || c.n > 0.45 * c.w * c.h) return false;
    function side(horizontal, pos) { // fraction of the side that has a pixel within 2px of the edge
      var hit = 0, len = horizontal ? c.w : c.h;
      for (var k = 0; k < len; k++) {
        var on = false;
        for (var e = 0; e < 3 && !on; e++) {
          var x = horizontal ? c.x0 + k : (pos ? c.x1 - e : c.x0 + e), y = horizontal ? (pos ? c.y1 - e : c.y0 + e) : c.y0 + k;
          if (lab[y * w + x] === c.id) on = true;
        }
        if (on) hit++;
      }
      return hit / len;
    }
    return side(true, 0) > 0.6 && side(true, 1) > 0.6 && side(false, 0) > 0.6 && side(false, 1) > 0.6;
  }

  /* -------- 12 equal boxes: portal glyphs sit at an even spacing, so once the spacing is known
     each glyph is read inside its own box. Glyphs that touch (two glowing Sunsets side by side)
     are cut apart at the box edge instead of being read as one wide glyph. -------- */
  function fitGrid(big) {
    var cs = big.map(function (c) { return (c.x0 + c.x1) / 2; }).sort(function (a, b) { return a - b; });
    var ws = big.map(function (c) { return c.x1 - c.x0 + 1; }).sort(function (a, b) { return a - b; });
    var wMed = ws[ws.length >> 1], pitches = [], best = null;
    for (var i = 0; i + 1 < cs.length; i++) { pitches.push(cs[i + 1] - cs[i]); if (i + 2 < cs.length) pitches.push((cs[i + 2] - cs[i]) / 2); }
    var seen = {};
    pitches.forEach(function (p) {
      if (p < wMed * 1.02 || p > wMed * 4) return;
      var pk = Math.round(p * 2); if (seen[pk]) return; seen[pk] = 1;
      cs.forEach(function (s0) {
        var hits = [], tol = 0.22 * p;
        for (var k = 0; k < 12; k++) {
          var want = s0 + k * p, near = null;
          cs.forEach(function (c) { if (Math.abs(c - want) <= tol && (near == null || Math.abs(c - want) < Math.abs(near - want))) near = c; });
          if (near != null) hits.push([k, near]);
        }
        if (hits.length < 10) return;
        // least-squares refit of start and spacing from the boxes that matched
        var n = hits.length, sk = 0, sc = 0, skk = 0, skc = 0;
        hits.forEach(function (h) { sk += h[0]; sc += h[1]; skk += h[0] * h[0]; skc += h[0] * h[1]; });
        var pp = (n * skc - sk * sc) / (n * skk - sk * sk || 1), ss = (sc - pp * sk) / n, res = 0;
        hits.forEach(function (h) { res += Math.abs(ss + h[0] * pp - h[1]); });
        var cand = { s: ss, p: pp, hits: n, res: res / n / pp };
        if (!best || cand.hits > best.hits || (cand.hits === best.hits && cand.res < best.res)) best = cand;
      });
    });
    if (!best) return null;
    // a 13th glyph-sized mark at the same spacing either side means a longer row (a keypad)
    var hs = big.map(function (c) { return c.y1 - c.y0 + 1; }).sort(function (a, b) { return a - b; }), hMed = hs[hs.length >> 1];
    best.ext = big.some(function (c) {
      var x = (c.x0 + c.x1) / 2, cw = c.x1 - c.x0 + 1, ch = c.y1 - c.y0 + 1;
      return (Math.abs(x - (best.s - best.p)) <= 0.22 * best.p || Math.abs(x - (best.s + 12 * best.p)) <= 0.22 * best.p) &&
        cw > wMed * 0.6 && cw < wMed * 1.6 && ch > hMed * 0.6 && ch < hMed * 1.6;
    });
    return best;
  }
  function gridSet(comps, s, p, y0, y1) {
    var set = [];
    for (var k = 0; k < 12; k++) {
      var L = s + (k - 0.5) * p, R = s + (k + 0.5) * p, items = [];
      comps.forEach(function (c) {
        if (c.cy < y0 || c.cy > y1) return;
        var ov = Math.min(c.x1, R) - Math.max(c.x0, L);
        if (ov > 0 && (ov >= 0.5 * c.w || ov >= 0.35 * p)) items.push(c);
      });
      var g = { items: items, x0: Math.round(L), x1: Math.round(R), y0: Math.round(y0), y1: Math.round(y1), clip: [Math.ceil(L), Math.floor(R)] };
      if (items.length) {
        g.y0 = 1e9; g.y1 = -1;
        items.forEach(function (c) { g.y0 = Math.min(g.y0, c.y0); g.y1 = Math.max(g.y1, c.y1); });
      }
      set.push(g);
    }
    set.grid = true;
    return set;
  }

  function readFromImageData(img, opts) {
    opts = opts || {};
    var w = img.width, h = img.height, n = w * h, d = img.data;
    var best = null;
    // brightness variants: plain luminance (both polarities), plus "whiteness" (bright and
    // colourless) so coloured UI such as the game's cyan glyph boxes or orange brackets drops out,
    // and its mirror for dark glyphs on a light page
    var L = luminance(d, n), MN = new Uint8Array(n), MX = new Uint8Array(n);
    for (var i = 0, j = 0; i < n; i++, j += 4) {
      var a = d[j + 3] / 255;
      var lo = Math.min(d[j], d[j + 1], d[j + 2]), hi = Math.max(d[j], d[j + 1], d[j + 2]);
      MN[i] = Math.max(0, lo - (hi - lo)) * a | 0;            // bright AND colourless
      MX[i] = Math.min(255, hi + (hi - lo)) * a | 0;          // dark AND colourless (inverted use)
    }
    var variants = [[L, false], [L, true], [MN, false], [MX, true]], pool = [];
    if (opts.only != null) variants = [variants[opts.only]];
    variants.forEach(function (vr) {
      var C = vr[0], inv = vr[1], t = otsu(C);
      var ths = [t, inv ? Math.max(10, t - 40) : Math.min(245, t + 40)];
      if (C === MN) ths.push(100, 150); if (C === MX) ths.push(155, 105);
      ths.forEach(function (th) {
        var m = binarize(C, w, h, inv, th), cc = components(m, w, h);
        var minH = Math.max(5, h * 0.012), list = cc.list.filter(function (c) {
          return c.n >= 3 && c.h <= h * 0.6 && c.w <= w * 0.25 && !(c.x0 === 0 && c.x1 === w - 1) && !isFrame(c, cc.lab, w);
        });
        var cut = 0;
        if (opts.cells) { // camera guide: the traveller lined the glyphs up in 12 boxes
          var G = opts.cells, gp = (G[1] - G[0]) / 12, gh = G[3] - G[2];
          // a glyph-sized shape running off the side of the picture: the row isn't fully in view yet
          if (list.some(function (c) { return (c.x0 <= 1 || c.x1 >= w - 2) && c.h >= gh * 0.4 && c.h <= gh * 1.5 && c.w < gp * 2 && c.cy >= G[2] - gh * 0.3 && c.cy <= G[3] + gh * 0.3; })) cut = 0.5;
          var gl = list.filter(function (c) { return c.n >= 6 && c.h >= gh * 0.15; });
          var fs = gridSet(gl, G[0] + gp / 2, gp, G[2] - gh * 0.3, G[3] + gh * 0.3), fsc = scoreSet(fs, cc.lab, w);
          var fc = {}, fm = 0; fsc.ms.forEach(function (q) { fc[q[0].k] = (fc[q[0].k] || 0) + 1; fm = Math.max(fm, fc[q[0].k]); });
          // every brightness cut-off gets a say in each box: a glow that blurs one cut-off into a
          // blob still shows the true shape at another
          fsc.total = fsc.mean - cut - (fm >= 8 ? 0.1 : 0) - (fsc.set.some(function (g) { return g.items.length && (g.x0 <= 1 || g.x1 >= w - 2); }) ? 0.5 : 0);
          if (opts.debug) opts.debug.push({ hex: fsc.ms.map(function (q) { return HEX[q[0].k]; }).join(''), total: +fsc.total.toFixed(3), fixed: true, v: (C === L ? 'L' : C === MN ? 'N' : 'X') + (inv ? 'i' : '') + th });
          if (fsc.mean > 0.75 && !cut) pool.push(fsc);
          if (!best || fsc.total > best.total) { best = fsc; best.inv = inv; }
        }
        var anchors = list.filter(function (c) { return c.h >= minH && c.w >= 3; });
        if (opts.crop) anchors = anchors.slice().sort(function (a, b) { return b.h - a.h; }).slice(0, 8);
        else anchors = anchors.slice().sort(function (a, b) { return b.n - a.n; }).slice(0, 160);
        var tried = {};
        anchors.forEach(function (a) {
          var H = a.h, band0 = a.cy - H * 0.95, band1 = a.cy + H * 0.95;
          var row = list.filter(function (c) { return c.cy >= band0 && c.cy <= band1 && c.h <= H * 1.8; });
          if (opts.crop) row = list;
          var cl = clusters(row, H);
          // split rows where a big gap breaks the strip
          var runs = [[]];
          cl.forEach(function (c, i) {
            if (i && c.x0 - cl[i - 1].x1 > H * 2.6 && !opts.crop) runs.push([]);
            runs[runs.length - 1].push(c);
          });
          runs.forEach(function (r) {
            var big = r.filter(function (c) { return (c.y1 - c.y0 + 1) >= H * 0.45; });
            if (big.length < 10) return;
            var key = (C === L ? 'L' : C === MN ? 'N' : 'X') + inv + ":" + th + ":" + r[0].x0 + ":" + r[r.length - 1].x1 + ":" + Math.round(a.cy / 4);
            if (tried[key]) return; tried[key] = 1;
            var cands = [];
            var gf = opts.crop ? null : fitGrid(big);
            if (gf) { var gs = gridSet(row, gf.s, gf.p, a.cy - H * 0.95, a.cy + H * 0.95); gs.ext = gf.ext; cands.push(gs); }
            if (big.length < 12) cands = cands.filter(function (c) { return c.grid; });
            else if (r.length === 12) cands.push(r);
            else if (r.length > 12) {
              cands.push(mergeTo(r, 12));
              // a stray mark or two beside the address: try each run of 12. A row of 15 or more
              // evenly spaced glyphs is a 16-glyph keypad (like the Map's), never an address.
              if (r.length <= 14) for (var i = 0; i + 12 <= r.length; i++) { var win = r.slice(i, i + 12); win.window = true; cands.push(win); }
            }
            cands.forEach(function (set) {
              var sc = scoreSet(set, cc.lab, w);
              if (set.window) sc.total -= 0.005;
              // a run counting up glyph by glyph (0,1,2,3...) is a keypad, not an address
              var up = 0, inc = 0; for (var u = 1; u < sc.ms.length; u++) { if (sc.ms[u][0].k === sc.ms[u - 1][0].k + 1) up++; if (sc.ms[u][0].k > sc.ms[u - 1][0].k) inc++; }
              if (up >= 7 || inc >= 9) sc.total -= 0.3;
              // eight or more of the same glyph is almost always a row of identical UI boxes or keys
              var cnt = {}, most = 0; sc.ms.forEach(function (m) { cnt[m[0].k] = (cnt[m[0].k] || 0) + 1; most = Math.max(most, cnt[m[0].k]); });
              if (most >= 8) sc.total -= 0.1;
              // eight or more of the same glyph is almost always a row of identical UI boxes or keys
              var cnt = {}, most = 0; sc.ms.forEach(function (m) { cnt[m[0].k] = (cnt[m[0].k] || 0) + 1; most = Math.max(most, cnt[m[0].k]); });
              if (most >= 8) sc.total -= 0.1;
              if (set.grid ? set.ext : r.length >= 15) sc.total -= 0.15;
              // camera guide: a glyph cut off at the edge of the picture means the row isn't lined up yet
              // camera guide: one glyph in each box, none cut off at the edge of the picture
              if (opts.cells && sc.set.some(function (g, i) {
                var p = (opts.cells[1] - opts.cells[0]) / 12, c = (g.x0 + g.x1) / 2, want = opts.cells[0] + (i + 0.5) * p;
                return Math.abs(c - want) > 0.5 * p || (g.items.length && (g.x0 <= 1 || g.x1 >= w - 2));
              })) sc.total -= 0.5;
              sc.total -= cut;
              if (opts.debug) opts.debug.push({ hex: sc.ms.map(function (m) { return HEX[m[0].k]; }).join(''), total: +sc.total.toFixed(3), mean: +sc.mean.toFixed(3), len: r.length, win: !!set.window, grid: !!set.grid, v: (C === L ? 'L' : C === MN ? 'N' : 'X') + (inv ? 'i' : '') + th });
              if (sc.mean > 0.75) pool.push(sc);
              if (!best || sc.total > best.total) { best = sc; best.inv = inv; }
            });
          });
        });
      });
    });
    if (!best) return null;
    // every reading of the same 12 boxes (at other brightness cut-offs) gets a say in each box:
    // a glow that blurs one cut-off into a blob still shows the true shape at another
    var bc = best.set.map(function (g) { return (g.x0 + g.x1) / 2; }), bp = (bc[11] - bc[0]) / 11 || 1;
    var acc = []; for (var ai = 0; ai < 12; ai++) acc.push(new Float64Array(16));
    pool.forEach(function (c) {
      if (c.set.length !== 12 || c.set.some(function (g, i) { return !g.items.length || Math.abs((g.x0 + g.x1) / 2 - bc[i]) > 0.35 * bp; })) return;
      var wgt = c.mean - 0.7;
      c.ms.forEach(function (lst, i) { lst.forEach(function (q) { acc[i][q.k] += q.s * wgt; }); });
    });
    if (opts.cells && acc[0].some(function (v) { return v > 0; })) {
      best.ms = best.ms.map(function (m, i) {
        var a = acc[i], ord = []; for (var k = 0; k < 16; k++) ord.push(k); ord.sort(function (x, y) { return a[y] - a[x]; });
        var own = {}; m.forEach(function (q) { own[q.k] = q.s; });
        return ord.map(function (k) { return { k: k, s: own[k] }; });
      });
    }
    return {
      hex: best.ms.map(function (m) { return HEX[m[0].k]; }).join(""),
      glyphs: best.ms.map(function (m) {
        var conf = Math.max(0, Math.min(1, (m[0].s - 0.45) / 0.4)) * Math.min(1, (m[0].s - m[1].s) / 0.08 + 0.2);
        return { k: m[0].k, s: m[0].s, alt: m[1].k, conf: Math.max(0, Math.min(1, conf)) };
      }),
      boxes: best.set.map(function (g) { return [g.x0, g.y0, g.x1, g.y1]; }),
      score: best.mean, inverted: best.inv
    };
  }

  function imageToData(src, maxW) {
    var w = src.naturalWidth || src.width, h = src.naturalHeight || src.height, s = Math.min(1, (maxW || 1400) / w);
    var cv = document.createElement("canvas"); cv.width = Math.round(w * s); cv.height = Math.round(h * s);
    var cx = cv.getContext("2d"); cx.drawImage(src, 0, 0, cv.width, cv.height);
    return { data: cx.getImageData(0, 0, cv.width, cv.height), scale: s, canvas: cv };
  }

  window.NMSGlyphReader = {
    HEX: HEX, NAMES: NAMES, loadTemplates: loadTemplates,
    read: function (imageData, opts) { return readFromImageData(imageData, opts); },
    imageToData: imageToData
  };

  /* -------- galaxy name: if the picture also shows the galaxy (the Map's keypad says
     "GALAXY  1. Euclid"), read it with an OCR engine that is only downloaded when needed -------- */
  var TESS = window.NMS_TESS || { js: "https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js", opts: {} };
  var tessP = null;
  function ocrWorker() {
    if (tessP) return tessP;
    tessP = new Promise(function (res, rej) {
      if (window.Tesseract) return res();
      var sc = document.createElement("script"); sc.src = TESS.js; sc.onload = res; sc.onerror = rej; document.head.appendChild(sc);
    }).then(function () { return window.Tesseract.createWorker("eng", 1, TESS.opts || {}); });
    tessP.catch(function () { tessP = null; });
    return tessP;
  }
  // language packs for the other scripts: same CDN and same way as the English one, fetched only when a picture has no readable Latin label
  var extraW = null, extraL = "";
  function ocrWorkerFor(lang) {
    if (lang === "eng") return ocrWorker();
    if (extraW && extraL === lang) return extraW;
    var prev = extraW; extraL = lang;
    extraW = ocrWorker().then(function () { if (prev) prev.then(function (w) { w.terminate(); }, function () {}); return window.Tesseract.createWorker(lang, 1, TESS.opts || {}); });
    extraW.catch(function () { extraW = null; extraL = ""; });
    return extraW;
  }
  function extraLangs() {
    var l = ""; try { l = (window.NMS_LANG && window.NMS_LANG()) || ""; } catch (e) {} l = String(l || navigator.language || "");
    var first = /^(ru|uk)/i.test(l) ? "rus" : /^ja/i.test(l) ? "jpn" : /^ko/i.test(l) ? "kor" : /^zh.*(tw|hk|hant)/i.test(l) ? "chi_tra" : /^zh/i.test(l) ? "chi_sim" : "";
    var all = ["rus", "jpn", "kor", "chi_sim", "chi_tra"];
    return first ? [first].concat(all.filter(function (x) { return x !== first; })) : all;
  }
  function lev(a, b) {
    var d = []; for (var i = 0; i <= a.length; i++) { d[i] = [i]; for (var j = 1; j <= b.length; j++) d[i][j] = i ? Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)) : j; }
    return d[a.length][b.length];
  }
  /* ---- galaxy name matching, v2 (all game languages) ----
     The game writes the galaxy under the 12 glyphs as a template: "<Galaxy word> <name>" ("Galáxia de Eissentam").
     Galaxies 1 to 5 have their own translated names. Names 6 to 256 are generated and mostly stay Latin letters.
     Names are matched in this order: (1) the game's own names for galaxies 1-5 in every game language,
     (2) Latin names, exact then close, (3) names written in Cyrillic / kana / Hangul, sounded out to Latin and matched by sound.
     When nothing is clearly the best match it returns -1 and the page asks the visitor to pick (never a silent wrong guess). */
  var GAL5 = {"english":["Euclid Galaxy","Hilbert Dimension","Calypso Galaxy","Hesperius Dimension","Hyades Galaxy"],"brazilianportuguese":["Galáxia de Euclides","Dimensão de Hilbert","Galáxia de Calipso","Dimensão de Hesperius","Galáxia das Híades"],"portuguese":["Galáxia Euclides","Dimensão Hilbert","Galáxia Calipso","Dimensão Hesperius","Galáxia Hiades"],"dutch":["Euclides-sterrenstelsel","Hilbert-dimensie","Kalypso-sterrenstelsel","Hesperius-dimensie","Hyaden-sterrenstelsel"],"french":["Galaxie Euclide","Dimension Hilbert","Galaxie Calypso","Dimension Hespéris","Galaxie Hyades"],"german":["Euklid-Galaxie","Hilbert-Dimension","Calypso-Galaxie","Hesperos-Dimension","Hyaden-Galaxie"],"italian":["Galassia di Euclide","Galassia di Hilbert","Galassia di Calipso","Dimensione di Esperide","Galassia delle Iadi"],"spanish":["Galaxia de Euclides","Dimensión de Hilbert","Galaxia de Calipso","Dimensión de Hespérides","Galaxia de Híades"],"polish":["Galaktyka Euklidesa","Wymiar Hilberta","Galaktyka Kalipso","Wymiar Hesperosa","Galaktyka Hiad"],"russian":["Евклидова галактика","Гильбертово измерение","Галактика Калипсо","Измерение Гесперы","Галактика Гиад"],"japanese":["ユークリッド銀河","ヒルベルト次元","カリプソ銀河","ヘスペリス次元","ヒヤデス銀河"],"korean":["유클리드 은하계","힐버트 차원","칼립소 은하계","헤스페리우스 차원","히아데스 은하계"],"simplifiedchinese":["欧几里得星系","希尔伯特维度","卡吕普索星系","赫斯珀洛斯维度","许阿得斯星系"],"traditionalchinese":["歐幾里得銀河系","希伯特維度","卡呂普索銀河系","赫斯珀洛斯維度","海亞蒂絲銀河系"]};
  // site language code -> game language (for showing the name of galaxies 1-5 in the visitor's own language)
  var GAL_SITE2GAME = { en: "english", de: "german", es: "spanish", fr: "french", it: "italian", nl: "dutch", pl: "polish", "pt-BR": "brazilianportuguese", ru: "russian", uk: "russian", ja: "japanese", ko: "korean", "zh-CN": "simplifiedchinese" };
  // words of the "<Galaxy> <name>" templates in every game language (dropped before the name is matched)
  var GAL_STOP = " galaxy galaxie galaxia galaxias galassia galaktyka galaktik galaxis galáxia sterrenstelsel dimension dimensão dimensión dimensie dimensione wymiar de di das delle von van of du des галактика измерение ";
  function galNorm(s) {
    return String(s).replace(/[À-ɏ]+/g, function (c) { return c.normalize("NFD").replace(/[̀-ͯ]/g, ""); }).toLowerCase()
      .replace(/(銀河系|銀河|星系|은하계|은하)/g, " $1 ")
      .replace(/[^a-z0-9Ѐ-ӿ぀-ヿ㐀-鿿가-힯]+/g, " ").trim();
  }
  var GAL5N = null;
  function gal5norm() {
    if (GAL5N) return GAL5N;
    GAL5N = []; var seen = {};
    Object.keys(GAL5).forEach(function (g) { GAL5[g].forEach(function (n, i) { var k = galNorm(n); if (!seen[k]) { seen[k] = 1; GAL5N.push([k, i]); } }); });
    return GAL5N;
  }
  // name shown for galaxy i (0-based): galaxies 1-5 in the visitor's own language when the game has it, otherwise the English name
  function galName(i, names, siteLang) { var g = siteLang === "en" ? "" : GAL_SITE2GAME[siteLang || ""]; return i < 5 && g && GAL5[g] ? GAL5[g][i] : names[i]; }
  // sounding out names written in other scripts
  var CYR = { а: "a", б: "b", в: "v", г: "g", д: "d", е: "e", ё: "e", ж: "zh", з: "z", и: "i", й: "y", к: "k", л: "l", м: "m", н: "n", о: "o", п: "p", р: "r", с: "s", т: "t", у: "u", ф: "f", х: "kh", ц: "ts", ч: "ch", ш: "sh", щ: "sh", ъ: "", ы: "y", ь: "", э: "e", ю: "yu", я: "ya", і: "i", ї: "yi", є: "ye", ґ: "g" };
  var KANA = { "ア": "a", "イ": "i", "ウ": "u", "エ": "e", "オ": "o", "カ": "ka", "キ": "ki", "ク": "ku", "ケ": "ke", "コ": "ko", "ガ": "ga", "ギ": "gi", "グ": "gu", "ゲ": "ge", "ゴ": "go", "サ": "sa", "シ": "shi", "ス": "su", "セ": "se", "ソ": "so", "ザ": "za", "ジ": "ji", "ズ": "zu", "ゼ": "ze", "ゾ": "zo", "タ": "ta", "チ": "chi", "ツ": "tsu", "テ": "te", "ト": "to", "ダ": "da", "ヂ": "ji", "ヅ": "zu", "デ": "de", "ド": "do", "ナ": "na", "ニ": "ni", "ヌ": "nu", "ネ": "ne", "ノ": "no", "ハ": "ha", "ヒ": "hi", "フ": "fu", "ヘ": "he", "ホ": "ho", "バ": "ba", "ビ": "bi", "ブ": "bu", "ベ": "be", "ボ": "bo", "パ": "pa", "ピ": "pi", "プ": "pu", "ペ": "pe", "ポ": "po", "マ": "ma", "ミ": "mi", "ム": "mu", "メ": "me", "モ": "mo", "ヤ": "ya", "ユ": "yu", "ヨ": "yo", "ラ": "ra", "リ": "ri", "ル": "ru", "レ": "re", "ロ": "ro", "ワ": "wa", "ヲ": "o", "ン": "n", "ヴ": "vu", "ー": "" };
  var KSMALL = { "ャ": "ya", "ュ": "yu", "ョ": "yo", "ァ": "a", "ィ": "i", "ゥ": "u", "ェ": "e", "ォ": "o" };
  var HL = "g kk n d tt r m b pp s ss  j jj ch k t p h".split(" "), HV = "a ae ya yae eo e yeo ye o wa wae oe yo u wo we wi yu eu ui i".split(" "), HT = ["", "g", "kk", "gs", "n", "nj", "nh", "d", "l", "lg", "lm", "lb", "ls", "lt", "lp", "lh", "m", "b", "bs", "s", "ss", "ng", "j", "ch", "k", "t", "p", "h"];
  function galSound(s) {
    var out = "", i, c, k;
    s = String(s).toLowerCase();
    for (i = 0; i < s.length; i++) {
      c = s.charAt(i); k = c.charCodeAt(0);
      if (CYR[c] != null) out += CYR[c];
      else if (k >= 0x30a1 && k <= 0x30fc || k >= 0x3041 && k <= 0x3096) {
        if (k >= 0x3041 && k <= 0x3096) c = String.fromCharCode(k + 0x60);   // hiragana -> katakana
        if (c === "ッ") { out += "\u0001"; continue; }
        if (KSMALL[c]) { out = out.replace(/[aiueo]$/, "") + KSMALL[c].replace(/^y/, out.slice(-2, -1) === "h" || /[sj]h?i?$/.test(out) ? "" : "y"); continue; }
        var r = KANA[c] != null ? KANA[c] : ""; if (out.slice(-1) === "\u0001") { out = out.slice(0, -1) + r.charAt(0); }
        out += r;
      } else if (k >= 0xac00 && k <= 0xd7a3) { k -= 0xac00; out += HL[Math.floor(k / 588)] + HV[Math.floor(k % 588 / 28)] + HT[k % 28]; }
      else if (/[a-z0-9]/.test(c)) out += c;
      else out += " ";
    }
    return out;
  }
  // a rough "how it sounds" skeleton so spellings in different scripts line up (Ickjamatew ~ Икьямэтью ~ イクジャマテュウ)
  function galSkel(s) {
    return String(s).toLowerCase().replace(/ck/g, "k").replace(/ph/g, "f").replace(/[cq]/g, "k").replace(/x/g, "ks").replace(/l/g, "r").replace(/v/g, "b").replace(/[dg]h/g, "$1").replace(/z/g, "s").replace(/ts|ch|sh|zh/g, "s").replace(/ng/g, "n").replace(/[aeiouywhj\s\u0001]/g, "").replace(/(.)\1+/g, "$1");
  }
  var GAL_LAT = null;
  function galLatin(names) {
    if (GAL_LAT && GAL_LAT.n === names) return GAL_LAT.v;
    var v = names.map(function (n, i) { var w = galNorm(n).split(" ")[0]; return { i: i, w: w, sk: galSkel(w) }; });
    GAL_LAT = { n: names, v: v }; return v;
  }
  function galaxyInText(text, names) {
    var lines = String(text).split(/\n+/).map(galNorm).filter(Boolean), all = lines.join(" "), best, i, j;
    if (!all) return -1;
    var N5 = gal5norm();
    // 1) the game's own names for galaxies 1-5, in any game language (whole label, tolerant of a letter or two)
    for (i = 0; i < N5.length; i++) { if (N5[i][0].length >= 5 && (" " + all + " ").indexOf(" " + N5[i][0] + " ") >= 0) return N5[i][1]; }
    // 2) Latin names: exact words first (6-256 are generated, so they are Latin in most languages), then close spellings
    var lat = galLatin(names), tokens = all.split(" ").filter(function (t) { return t.length >= 4 && /^[a-z]+$/.test(t) && GAL_STOP.indexOf(" " + t + " ") < 0; });
    for (j = 0; j < tokens.length; j++) for (i = 0; i < lat.length; i++) if (tokens[j] === lat[i].w) return i;
    var cands = [];
    lines.forEach(function (L) {
      N5.forEach(function (p) {
        var F = p[0], tol = /[a-z]/.test(F) ? Math.floor(F.length / 7) : 1; if (F.length < 6 || tol < 1) return;
        for (var w = F.length - 1; w <= F.length + 1; w++) for (var s = 0; s + w <= L.length; s++) { var d = lev(F, L.substr(s, w)); if (d <= tol) cands.push([d, p[1]]); }
      });
    });
    if (cands.length) { cands.sort(function (a, b) { return a[0] - b[0]; }); if (cands.every(function (c) { return c[1] === cands[0][1]; }) || cands[0][0] < cands[1][0]) return cands[0][1]; }
    var re = /\b(\d{1,3})\s*[.\-:·]?\s+([A-Za-z][A-Za-z']{3,})/g, m;     // "12. Name" with a slightly misread name: the number decides, the name must be close
    while ((m = re.exec(text))) { var n = +m[1] - 1; if (n < 0 || n > 255) continue; var want = names[n].toLowerCase().split(" ")[0], got = m[2].toLowerCase(); if (lev(want, got) <= Math.max(1, Math.floor(want.length / 4))) return n; }
    best = null;
    tokens.forEach(function (t) {
      if (t.length < 5) return; var ds = lat.map(function (x) { return [lev(x.w, t), x.i, x.w.length]; }).sort(function (a, b) { return a[0] - b[0]; });
      if (ds[0][0] <= Math.floor(ds[0][2] * (ds[0][2] >= 7 ? 0.34 : 0.25)) && ds[1][0] - ds[0][0] >= 2 && (!best || ds[0][0] < best[0])) best = ds[0];
    });
    if (best) return best[1];
    var pre = [];
    tokens.forEach(function (t) { lat.forEach(function (x) { if (x.w.length >= 6 && t.length > x.w.length && t.indexOf(x.w) === 0) pre.push(x.i); }); });
    if (pre.length && pre.every(function (v) { return v === pre[0]; })) return pre[0];
    // 3) names written in Cyrillic / kana / Hangul: sound them out and match by sound, only if one name is clearly closest
    var raw = String(text).split(/\n+/).join(" ").replace(/(銀河系|銀河|星系|은하계|은하|галактика|измерение|次元)/gi, " ");
    var groups = raw.match(/[Ѐ-ӿぁ-ヿー가-힣]{3,}/g) || [], found = null;
    groups.forEach(function (g) {
      var snd = galSound(g).replace(/[^a-z\u0001]/g, ""), sk = galSkel(snd); if (sk.length < 3) return;
      var ds = lat.map(function (x) { var a = lev(sk, x.sk), b = lev(snd, x.w); return [a * 2 + b / 3, x.i, a, x.sk.length, b]; }).sort(function (a, b) { return a[0] - b[0]; });
      if (ds[0][2] <= (ds[0][3] <= 4 ? 0 : 1) && ds[0][4] <= 0.65 * Math.max(snd.length, 6) && ds[1][0] - ds[0][0] >= 0.6 && (!found || ds[0][0] < found[0])) found = ds[0];
    });
    return found ? found[1] : -1;
  }
  // canvas: the picture; box: [x0,y0,x1,y1] of the glyph row in canvas pixels
  function readGalaxy(canvas, box, names) {
    var H = Math.max(8, box[3] - box[1]), W = box[2] - box[0];
    // two crops: "wide" (the glyph row and the lines around it) and "tight" (just the label line under the glyphs, which reads best)
    function crop(x0, y0, x1, y1) {
      x0 = Math.max(0, x0); y0 = Math.max(0, y0); x1 = Math.min(canvas.width, x1); y1 = Math.min(canvas.height, y1);
      var k = Math.max(1, Math.min(4, 2400 / Math.max(1, x1 - x0), 70 / H));
      var c = document.createElement("canvas"); c.width = Math.max(1, Math.round((x1 - x0) * k)); c.height = Math.max(1, Math.round((y1 - y0) * k));
      var cx = c.getContext("2d"); cx.imageSmoothingQuality = "high"; cx.drawImage(canvas, x0, y0, x1 - x0, y1 - y0, 0, 0, c.width, c.height);
      return { c: c, cx: cx };
    }
    var wide = crop(box[0] - W * 0.25, box[1] - H * 7, box[2] + W * 0.25, box[3] + H * 4);
    var tight = crop(box[0] - W * 0.04, box[3] - H * 0.15, box[2] + W * 0.1, box[3] + H * 3.2);
    // grey, contrast-stretched and inverted copy (white text on a busy screenshot reads badly as-is); th = how much counts as text
    function boosted(cr, th) {
      var d = cr.cx.getImageData(0, 0, cr.c.width, cr.c.height), a = d.data, lo = 255, hi = 0, i, v;
      for (i = 0; i < a.length; i += 4) { v = 0.3 * a[i] + 0.59 * a[i + 1] + 0.11 * a[i + 2]; a[i] = v; if (v < lo) lo = v; if (v > hi) hi = v; }
      var r = Math.max(1, hi - lo);
      for (i = 0; i < a.length; i += 4) { v = (a[i] - lo) / r; v = v > th ? 0 : 255; a[i] = a[i + 1] = a[i + 2] = v; }
      var b = document.createElement("canvas"); b.width = cr.c.width; b.height = cr.c.height; b.getContext("2d").putImageData(d, 0, 0); return b;
    }
    function tryWorker(lang, plan) {
      return ocrWorkerFor(lang).then(function (wk) {
        var i = 0;
        function step() {
          if (i >= plan.length) return -1;
          var p = plan[i++];
          return wk.recognize(p[1] == null ? p[0].c : boosted(p[0], p[1])).then(function (o) { var g = galaxyInText(o.data.text || "", names); return g >= 0 ? g : step(); });
        }
        return step();
      });
    }
    // English/Latin first (covers every Latin-script language); only if that finds nothing, the language packs for other scripts, the visitor's own language first
    return tryWorker("eng", [[tight, null], [wide, null], [tight, 0.75], [tight, 0.62], [wide, 0.62], [wide, 0.75]]).then(function (g) {
      if (g >= 0) return g;
      var list = extraLangs(), k = 0;
      function next() { if (k >= list.length) return -1; return tryWorker(list[k++] + "+eng", [[tight, null], [tight, 0.75], [wide, null]]).then(function (x) { return x >= 0 ? x : next(); }, next); }
      return next();
    });
  }
  window.NMSGlyphReader.galaxyInText = galaxyInText;
  window.NMSGlyphReader.readGalaxy = readGalaxy;

  /* ================= UI ================= */
  var CFG = window.NMS_GR || {};
  var BASE = CFG.base || "glyphs/";
  var ICONS = CFG.icons || "/crystal/";
  var GALAXIES = null;
  function GN(i) { var l = ""; try { l = window.NMS_LANG ? window.NMS_LANG() : ""; } catch (e) {} return galName(i, GALAXIES || [], l); }
  var MAP = "https://map.nomansskyhub.app/";
  var HUB = "https://nomansskyhub.app/";

  function el(tag, cls, html) { var e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; }
  function traveller() { try { var m = document.cookie.match(/(?:^|; )nmsTraveller=([^;]*)/); return m ? JSON.parse(decodeURIComponent(m[1])) : {}; } catch (e) { return {}; } }

  function buildUI() {
    var toggle = document.querySelector(".mode-toggle"), enBtn = document.getElementById("modeEnBtn"), glBtn = document.getElementById("modeGlyphBtn");
    var enMode = document.getElementById("enMode"), glyphMode = document.getElementById("glyphMode");
    var host = CFG.host;
    if (!host && (!toggle || !enBtn)) return;
    var btn = el("button", "mode-btn gr-mode-btn", "&#9651; Portal Glyphs");
    btn.type = "button"; btn.id = "modePortalBtn";
    if (!host) toggle.appendChild(btn);

    var box = el("section", "gr-wrap"); box.id = "portalMode"; if (!host) box.style.display = "none";
    box.innerHTML =
      '<div class="gr-panel">' +
      '<div class="gr-head"><span class="gr-kick">// Portal glyph reader //</span><h2>Read a portal address from a screenshot</h2>' +
      '<p>Drop, paste or pick a screenshot showing the 12 glyphs in a row. From the game&rsquo;s photo mode, a base or discovery page, or a Reddit post. It&rsquo;s read on your device; nothing is uploaded.</p></div>' +
      '<div class="gr-pick-row"><label class="gr-drop" id="grDrop" tabindex="0"><input type="file" accept="image/*" id="grFile" multiple hidden>' +
      '<span class="gr-drop-ic">&#9635;</span><span class="gr-drop-t">Choose a screenshot</span><span class="gr-drop-s">one or many &middot; drag them here &middot; or paste (Ctrl+V)</span></label>' +
      '<button type="button" class="gr-drop gr-cam" id="grScan"><span class="gr-drop-ic">&#9673;</span><span class="gr-drop-t">Scan with camera</span><span class="gr-drop-s">point at the screen, it reads by itself</span></button></div>' +
      '<label class="gr-photo-link"><input type="file" accept="image/*" capture="environment" id="grCamFile" hidden>or take a single photo instead</label>' +
      '<details class="gr-tipd"><summary><span aria-hidden="true">&#9432;</span> <span>Tips</span></summary><p class="gr-tip">Best results: a screenshot, or a photo taken straight-on and close so the 12 glyphs fill the width. Glyphs in boxes, like the game&rsquo;s own address bar, are fine.</p></details>' +
      '<div class="gr-batch" id="grBatch" hidden></div>' +
      '<div class="gr-stage" id="grStage" hidden><canvas id="grCanvas"></canvas><div class="gr-stage-note" id="grNote"></div>' +
      '<button type="button" class="gr-btn gr-rescan" id="grRescan" hidden><img src="' + ICONS + 'ci-refresh.webp?v=20261112" alt="Rescan" width="18" height="18" style="vertical-align:middle"> <span>Rescan</span></button> <button type="button" class="gr-btn gr-rmpic" id="grRmPic">Remove picture</button></div>' +
      '<div class="gr-result">' +
      '<div class="gr-lbl">Glyph address <span class="gr-help">tap a glyph to change it</span></div>' +
      '<div class="gr-slots" id="grSlots"></div>' +
      '<div class="gr-hexrow"><span class="gr-lbl">Hex</span><input class="gr-hex" id="grHex" type="text" inputmode="text" autocapitalize="characters" autocomplete="off" autocorrect="off" spellcheck="false" maxlength="14" placeholder="Type or paste the hex" aria-label="Hex address"></div>' +
      '<div class="gr-galrow"><label class="gr-lbl" for="grGal">Galaxy</label><select id="grGal" translate="no"></select></div>' +
      '<div class="gr-planet" id="grPlanet" hidden></div>' +
      '<div class="gr-galpop" id="grGalPop" role="alert" hidden><b><img src="' + ICONS + 'ci-alert.webp?v=20261201" alt="Warning" width="16" height="16" style="vertical-align:-3px;margin-right:5px"> Galaxy unavailable</b><span>Please choose from the dropdown list.</span><small id="grGalPopNow"></small><button type="button" class="gr-galpop-x" id="grGalPopX" aria-label="Dismiss">&times;</button></div>' +
      '<div class="gr-actions">' +
      '<a class="gr-btn primary" id="grMap" target="_blank" rel="noopener">Open on Galactic Map &rarr;</a>' +
      '<div class="gr-actrow"><a class="gr-btn" id="grHub" target="_blank" rel="noopener">Dial on the Hub</a>' +
      '<button class="gr-btn" type="button" id="grCopy">Copy hex</button>' +
      '<button class="gr-btn" type="button" id="grClear">Clear</button></div></div>' +
      '</div>' +
      '<button type="button" class="gr-padbtn" id="grPadBtn" aria-expanded="false" aria-controls="grPad"><span aria-hidden="true">&#9000;</span> <span>Tap the glyphs yourself</span> <span class="gr-caret" aria-hidden="true">&#9662;</span></button><div class="gr-pad" id="grPad" hidden></div>' +
      '</div>' +
      '<div class="gr-live" id="grLive" hidden><div class="gr-live-box"><video id="grVideo" playsinline muted autoplay></video>' +
      '<div class="gr-live-guide" id="grGuide"><i></i><i></i><i></i><i></i>' +
      '<div class="gr-count" id="grCount" translate="no" hidden></div>' +
      '<div class="gr-steady" id="grSteady"><b><s id="grSteadyBar"></s></b><span id="grSteadyT">Hold still</span></div></div>' +
      '<div class="gr-live-top">Line up one glyph in each box<small>Turn your phone sideways for a bigger view</small></div>' +
      '<div class="gr-live-status" id="grLiveStatus">Starting camera…</div>' +
      '<div class="gr-zoom" id="grZoomRow"><span aria-hidden="true">&minus;</span><input type="range" id="grZoom" min="1" max="3" step="0.1" value="1" aria-label="Zoom"><span aria-hidden="true">+</span><b id="grZoomV" translate="no">1.0&times;</b></div>' +
      '<div class="gr-live-bar"><div class="gr-live-side">' +
      '<button type="button" class="gr-lbtn" id="grTorch" aria-pressed="false" hidden><span><img class="ci" src="' + ICONS + 'ci-torch.webp?v=20261201" alt="Torch" width="20" height="20" style="filter:saturate(.8) brightness(.88)"></span><span>Torch</span></button>' +
      '<button type="button" class="gr-lbtn" id="grTimer" aria-pressed="false"><span><img class="ci" src="' + ICONS + 'ci-hourglass.webp?v=20261201" alt="Timer" width="20" height="20" style="filter:saturate(.8) brightness(.88)"></span><span>3s timer</span></button></div>' +
      '<button type="button" class="gr-shutter" id="grShutter" aria-label="Snap" title="Snap"><i></i></button>' +
      '<div class="gr-live-side gr-right"><button type="button" class="gr-lbtn" id="grLiveX"><span aria-hidden="true">&times;</span><span>Cancel</span></button></div></div></div></div>' +
      '<div class="gr-pick" id="grPick" hidden><div class="gr-pick-box"><div class="gr-lbl">Pick the right glyph</div><div class="gr-pick-grid" id="grPickGrid"></div><button class="gr-btn" type="button" id="grPickX">Cancel</button></div></div>';
    if (host) host.appendChild(box); else (glyphMode || enMode).parentNode.insertBefore(box, (glyphMode || enMode).nextSibling);

    var teaser = document.getElementById("grTeaser");
    if (teaser) teaser.addEventListener("click", function () { btn.click(); try { box.scrollIntoView({ behavior: "smooth", block: "start" }); } catch (e) {} });
    function show(on) {
      if (host) return;
      if (teaser) teaser.hidden = on;
      box.style.display = on ? "" : "none";
      if (on) { enMode.style.display = "none"; if (glyphMode) glyphMode.style.display = "none"; [enBtn, glBtn].forEach(function (b) { b && b.classList.remove("active"); }); btn.classList.add("active"); }
      else btn.classList.remove("active");
      try { localStorage.setItem("nms_translator_portal", on ? "1" : "0"); } catch (e) {}
    }
    if (!host) btn.addEventListener("click", function () { show(true); if (history.replaceState) history.replaceState(null, "", "#portal"); });
    if (!host) [enBtn, glBtn].forEach(function (b) { b && b.addEventListener("click", function () { show(false); if (location.hash === "#portal" && history.replaceState) history.replaceState(null, "", location.pathname + location.search); }); });

    var wasFull = false, padAt = -1;
    function setPad(on) {
      var p = box.querySelector("#grPad"), pb = box.querySelector("#grPadBtn"); if (!p || !pb) return;
      p.hidden = !on; pb.setAttribute("aria-expanded", on ? "true" : "false"); pb.classList.toggle("open", on);
      if (!on) padAt = -1;
    }
    var addr = [], conf = [], slots = box.querySelector("#grSlots"), hexEl = box.querySelector("#grHex"), gal = box.querySelector("#grGal");
    var mapA = box.querySelector("#grMap"), hubA = box.querySelector("#grHub");
    // home galaxy from the Hub traveller ID; the last-used galaxy only fills in when there is no ID
    var t = traveller(), home = parseInt(t.g, 10), hasHome = !isNaN(home) && home >= 0, gi = hasHome ? home : 0;
    if (!hasHome) { try { var sg = parseInt(localStorage.getItem("nms_translator_gal"), 10); if (!isNaN(sg)) gi = sg; } catch (e) {} }

    function glyphImg(k) { return '<img src="' + BASE + 'g-' + HEX[k] + '.png" alt="' + NAMES[k] + ' (' + HEX[k] + ')">'; }
    function render() {
      var h = "";
      for (var i = 0; i < 12; i++) {
        var k = addr[i], c = conf[i];
        h += '<button type="button" class="gr-slot' + (k == null ? ' empty' : '') + (c != null && c < 0.5 ? ' unsure' : '') + '" data-i="' + i + '" title="' + (k == null ? 'Empty' : NAMES[k] + ' (' + HEX[k] + ')' + (c != null && c < 0.5 ? ' · please check' : '')) + '">' + (k == null ? '<span>' + (i + 1) + '</span>' : glyphImg(k)) + '</button>';
      }
      slots.innerHTML = h;
      if (addr.length && !editing) { editing = true; if (typeof bMode === "function") bMode(); }
      var full = addr.length === 12 && addr.every(function (k) { return k != null; });
      if (full && !wasFull) {
        setPad(false);
        try { box.querySelector(".gr-result").scrollIntoView({ behavior: "smooth", block: "start" }); } catch (e) {}
      }
      wasFull = full;
      var hex = addr.map(function (k) { return k == null ? "·" : HEX[k]; }).join("");
      if (document.activeElement !== hexEl) hexEl.value = addr.length ? hex.replace(/·/g, "?") : "";
      var g = gal.value || gi;
      mapA.classList.toggle("off", !full); hubA.classList.toggle("off", !full);
      planetTile(full ? hex : null, g);
      if (full) {
        mapA.href = MAP + "?arrival=1&addr=" + hex + "&galaxy=" + g;
        hubA.href = HUB + "?g=" + g + "&a=" + hex + "#dialer";
      } else { mapA.removeAttribute("href"); hubA.removeAttribute("href"); }
    }
    // 2026-10-23: planet tile from NMS Almanac (via the Galactic Map's almanac function, key stays
    // on the map's server). A traveller's own edit on the Galactic Map wins over Almanac data.
    var planetEl = box.querySelector("#grPlanet"), planetFor = "", ALM_CACHE = {};
    function pEl(tag, text, cls) { var e = document.createElement(tag); if (text != null) e.textContent = text; if (cls) e.className = cls; return e; }
    // 2026-12-01: Xenodex pets lookup (xenodex-pets.json next to the page: [id, name, hex12 or "", galaxy index or -1, planet name]).
    var XEN = "https://xenodexnomanssky.fun/", XEN_P = null;
    function xenPets() {
      if (!XEN_P) XEN_P = fetch(CFG.petsUrl || "/xenodex-pets.json").then(function (r) { return r.ok ? r.json() : { p: [] }; }).then(function (d) { return d.p || []; }).catch(function () { return []; });
      return XEN_P;
    }
    // 2026-12-18 (Tony): pets that share a name at one address show once with a count (Name x2), linked to the first card
    function petRows(a) { var seen = {}, rows = []; a.forEach(function (m) { var k = m[1] || ("#" + m[0]); if (seen[k]) seen[k].n++; else { seen[k] = { m: m, n: 1 }; rows.push(seen[k]); } }); return rows; }
    function petsFor(list, hex, g, names) {
      var ns = names.map(function (x) { return String(x || "").trim().toLowerCase(); }).filter(Boolean);
      return list.filter(function (m) {
        if (m[2]) return m[2] === String(hex).toUpperCase() && (m[3] < 0 || m[3] === Number(g));
        return m[4] && m[3] === Number(g) && ns.indexOf(String(m[4]).trim().toLowerCase()) >= 0;
      });
    }
    function planetTile(hex, g) {
      if (!planetEl) return;
      if (!hex) { planetFor = ""; planetEl.hidden = true; planetEl.textContent = ""; return; }
      var k = g + ":" + hex; if (planetFor === k) return; planetFor = k;
      planetEl.hidden = false; planetEl.textContent = ""; planetEl.appendChild(pEl("div", "Scanning planet…", "gr-planet-wait"));
      var P = parseInt(hex.charAt(0), 16), sysHex = "1" + hex.slice(1);
      var got = ALM_CACHE[k] ? Promise.resolve(ALM_CACHE[k]) : Promise.all([
        fetch(MAP + ".netlify/functions/almanac?addr=" + hex + "&galaxy=" + g).then(function (r) { return r.json(); }).catch(function () { return { ok: false }; }),
        fetch(MAP + ".netlify/functions/system-edit?sys=" + g + ":" + sysHex).then(function (r) { return r.json(); }).catch(function () { return null; })
      ]).then(function (res) { ALM_CACHE[k] = res; return res; });
      got.then(function (res) {
        if (planetFor !== k) return;
        var a = res[0], ed = res[1], sysEd = ed && ed.ok && ed.found && ed.system ? ed.system.data : null;
        var body = null; ((a && a.bodies) || []).forEach(function (b) { if (b.p === P) body = b; });
        // a traveller's edit: match by their typed name first (their saved order can differ from the game's)
        var eds = sysEd && sysEd.bodies ? sysEd.bodies : [], low = function (x) { return String(x || "").trim().toLowerCase(); }, eb = null;
        eds.forEach(function (x) { if (!eb && x && low(x.name) && low(x.name) === low(body.name)) eb = x; });
        if (!eb && eds[P - 1]) { var cand = eds[P - 1]; var clash = low(cand.name) && ((a.bodies || []).some(function (x) { return x !== body && low(x.name) === low(cand.name); })); if (!clash) eb = cand; }
        planetEl.textContent = "";
        if (!a || !a.ok) { planetEl.appendChild(pEl("div", a && a.busy ? "NMS Almanac is busy right now. Please try again later." : "Couldn't reach NMS Almanac right now. Try again later.", "gr-planet-wait")); return; }
        if (!a.found || !body) { planetEl.appendChild(pEl("div", "NMS Almanac has no planet at this address.", "gr-planet-wait")); return; }
        var name = eb && eb.name ? eb.name : body.name;
        var desc = eb && eb.biome ? eb.biome + (eb.subtype ? " (" + eb.subtype + ")" : "") : body.desc;
        var weather = eb && eb.descriptor ? eb.descriptor : body.weather;
        var sent = eb && eb.sentinel && eb.sentinel !== "None" ? eb.sentinel : body.sentinels;
        var sysName = sysEd && sysEd.name ? sysEd.name : (a.system && a.system.name);
        planetEl.classList.toggle("gr-planet-nodisc", !body.discSmall);
        if (body.discSmall) { var img = document.createElement("img"); img.alt = ""; img.className = "gr-planet-disc"; img.src = body.discSmall; planetEl.appendChild(img); }
        var t = pEl("div", null, "gr-planet-t");
        t.appendChild(pEl("div", (body.moonOf ? "☾ " : "") + (name || "Unnamed"), "gr-planet-n"));
        var l = pEl("div", null, "gr-planet-l"); l.appendChild(document.createTextNode(desc || ""));
        if (weather) { l.appendChild(document.createTextNode(" · ")); l.appendChild(pEl("span", weather, body.extreme && !(eb && eb.descriptor) ? "gr-ex" : "")); }
        t.appendChild(l);
        t.appendChild(pEl("div", ["Sentinels: " + (sent || "?"), "Fauna " + (body.fauna != null ? body.fauna : "?"), "Flora " + (body.flora != null ? body.flora : "?")].join(" · "), "gr-planet-l"));
        var gl = pEl("div", null, "gr-planet-glyphs"); gl.setAttribute("translate", "no");
        for (var i = 0; i < 12; i++) { var gi2 = document.createElement("img"); var kk = HEX.indexOf(hex.charAt(i)); gi2.src = BASE + "g-" + HEX[kk] + ".png"; gi2.alt = NAMES[kk] + " (" + HEX[kk] + ")"; gl.appendChild(gi2); }
        var c = pEl("div", null, "gr-planet-c");
        if (sysName) c.appendChild(document.createTextNode("in " + sysName + " · "));
        c.appendChild(document.createTextNode("Data: "));
        var al = pEl("a", "NMS Almanac"); al.href = "https://nmsalmanac.com"; al.target = "_blank"; al.rel = "noopener";
        c.appendChild(al); t.appendChild(c);
        // 2026-12-01 (Tony, agreed with Belchior): a pet at this address (or on a planet of this name, for pets
        // Xenodex has no address for) gets Xenodex's credit and a link to its card. Pet pictures are theirs.
        var petEl = pEl("div", null, "gr-planet-c gr-planet-pet"); petEl.hidden = true; t.appendChild(petEl);
        xenPets().then(function (list) {
          if (planetFor !== k) return;
          var hits = petsFor(list, hex, g, [name, body.gameName, body.name]);
          if (!hits.length) return;
          petEl.appendChild(document.createTextNode("Pet: "));
          var prow = petRows(hits);
          prow.slice(0, 3).forEach(function (o, n) {
            var m = o.m;
            if (n) petEl.appendChild(document.createTextNode(" · "));
            var pa = pEl("a", (m[1] || "Pet") + " (Xenodex #" + m[0] + ")" + (o.n > 1 ? " \u00d7" + o.n : "")); pa.href = XEN + "?tab=pets&id=" + m[0] + "&ref=nmshub-map"; pa.target = "_blank"; pa.rel = "noopener"; pa.setAttribute("translate", "no");
            petEl.appendChild(pa);
          });
          if (prow.length > 3) petEl.appendChild(document.createTextNode(" +" + (prow.length - 3)));
          petEl.appendChild(document.createTextNode(" · ")); petEl.appendChild(document.createTextNode("Data: "));
          var xa = pEl("a", "Xenodex"); xa.href = XEN + "?tab=pets&ref=nmshub-map"; xa.target = "_blank"; xa.rel = "noopener"; xa.setAttribute("translate", "no");
          petEl.appendChild(xa); petEl.appendChild(document.createTextNode(" · ")); petEl.appendChild(pEl("span", "Opens in a new page", "gr-newpage")); petEl.hidden = false;
        });
        planetEl.appendChild(t);
        planetEl.appendChild(gl);
        // 2026-10-24 (Tony): the Almanac's own 1200x630 card picture (disc, name, facts, galaxy, glyphs).
        // Phones: share sheet with the picture's link (chats show the picture); elsewhere it opens to save.
        if (body.card) {
          var cb = pEl("button", null, "gr-btn gr-planet-card"); cb.type = "button";
          var ci = pEl("span", ""); ci.setAttribute("aria-hidden", "true"); var cim = document.createElement("img"); cim.src = (CFG.cameraIcon || "/nms-ci/ci-camera.webp") + "?v=20261120"; cim.alt = ""; cim.width = 18; cim.height = 18; cim.style.cssText = "width:18px;height:18px;vertical-align:middle;margin-right:6px"; ci.appendChild(cim);
          cb.appendChild(ci); cb.appendChild(pEl("span", "Share planet card"));
          cb.addEventListener("click", function () {
            if (navigator.share) { navigator.share({ title: name || "Planet", text: (name || "Planet") + " · " + hex, url: body.card }).catch(function () {}); }
            else window.open(body.card, "_blank", "noopener");
          });
          planetEl.appendChild(cb);
        }
      });
    }
    // 2026-10-23 (Tony): the hex can be typed or pasted too, e.g. to fix a glyph the camera misread.
    // Each hex digit sets its glyph box; "?" (or a gap) leaves a box empty.
    hexEl.addEventListener("input", function () {
      var v = hexEl.value.toUpperCase().replace(/[^0-9A-F?·]/g, "").slice(0, 12);
      if (hexEl.value !== v) hexEl.value = v;
      addr = []; conf = [];
      for (var i = 0; i < v.length; i++) { var k = HEX.indexOf(v.charAt(i)); addr.push(k < 0 ? null : k); conf.push(k < 0 ? null : 1); }
      trim(); render();
    });
    hexEl.addEventListener("blur", function () { render(); });
    hexEl.addEventListener("keydown", function (e) { if (e.key === "Enter") hexEl.blur(); });
    slots.addEventListener("click", function (e) {
      var b = e.target.closest(".gr-slot"); if (!b) return;
      var si = +b.dataset.i;
      if (addr[si] == null) { padAt = si; setPad(true); try { pad.scrollIntoView({ behavior: "smooth", block: "nearest" }); } catch (e2) {} }
      else openPicker(si);
    });
    // keypad
    var pad = box.querySelector("#grPad"), padBtn = box.querySelector("#grPadBtn"), ph = "";
    for (var k = 0; k < 16; k++) ph += '<button type="button" class="gr-key" data-k="' + k + '" title="' + NAMES[k] + ' (' + HEX[k] + ')">' + glyphImg(k) + '<i>' + HEX[k] + '</i></button>';
    ph += '<button type="button" class="gr-key gr-back" title="Backspace"><img src="' + ICONS + 'ci-backspace.webp?v=20261112" alt="Backspace" width="20" height="20"></button>';
    pad.innerHTML = ph;
    padBtn.addEventListener("click", function () { setPad(pad.hidden); });
    pad.addEventListener("click", function (e) {
      var b = e.target.closest(".gr-key"); if (!b) return;
      if (b.classList.contains("gr-back")) { var j = lastFilled(); if (j >= 0) { addr[j] = null; conf[j] = null; } }
      else {
        var i = padAt >= 0 && addr[padAt] == null ? padAt : addr.indexOf(null); if (i < 0) i = addr.length; padAt = -1;
        if (i < 12) { while (addr.length < i) { addr.push(null); conf.push(null); } addr[i] = +b.dataset.k; conf[i] = null; }
      }
      trim(); render();
    });
    function lastFilled() { for (var i = 11; i >= 0; i--) if (addr[i] != null) return i; return -1; }
    function trim() { while (addr.length && addr[addr.length - 1] == null) { addr.pop(); conf.pop(); } }

    // picker
    var pick = box.querySelector("#grPick"), pickGrid = box.querySelector("#grPickGrid"), pickI = 0;
    var pg = ""; for (k = 0; k < 16; k++) pg += '<button type="button" class="gr-key" data-k="' + k + '">' + glyphImg(k) + '<i>' + NAMES[k] + '</i></button>';
    pickGrid.innerHTML = pg;
    function openPicker(i) { pickI = i; pick.hidden = false; }
    pickGrid.addEventListener("click", function (e) {
      var b = e.target.closest(".gr-key"); if (!b) return;
      while (addr.length <= pickI) { addr.push(null); conf.push(null); }
      addr[pickI] = +b.dataset.k; conf[pickI] = 1; pick.hidden = true; trim(); render();
    });
    box.querySelector("#grPickX").addEventListener("click", function () { pick.hidden = true; });
    pick.addEventListener("click", function (e) { if (e.target === pick) pick.hidden = true; });

    box.querySelector("#grCopy").addEventListener("click", function () {
      var hex = hexEl.value; if (!/^[0-9A-F]{12}$/.test(hex)) return note("Fill all 12 glyphs first.");
      (navigator.clipboard ? navigator.clipboard.writeText(hex) : Promise.reject()).then(function () { note("Copied " + hex); }, function () { note(hex); });
    });
    box.querySelector("#grClear").addEventListener("click", function () { addr = []; conf = []; galGen++; stage.hidden = true; box.querySelector("#grRescan").hidden = true; render(); });
    [mapA, hubA].forEach(function (a) { a.addEventListener("click", function (e) { if (a.classList.contains("off")) { e.preventDefault(); note("Fill all 12 glyphs first."); } }); });
    if (CFG.onDial) {
      hubA.textContent = CFG.dialLabel || "Dial it on the ring"; hubA.removeAttribute("target"); if (CFG.dialPulse) hubA.classList.add("gr-pulse");
      hubA.addEventListener("click", function (e) {
        if (hubA.classList.contains("off")) return;
        e.preventDefault();
        var hx = addr.map(function (k) { return HEX[k]; }).join("");
        CFG.onDial(hx, parseInt(gal.value || gi, 10) || 0);
      });
    }

    // galaxies
    fetch("galaxies.json").then(function (r) { return r.json(); }).then(function (list) {
      GALAXIES = list;
      gal.innerHTML = list.map(function (n, i) { return '<option value="' + i + '">' + (i + 1) + ' · ' + GN(i) + '</option>'; }).join("");
      gal.value = gi; render();
    }).catch(function () { gal.innerHTML = '<option value="0">1 · Euclid</option>'; });
    // "galaxy unavailable" popup: shown when a picture/camera read finds no galaxy name
    var galPop = box.querySelector("#grGalPop"), galPopNow = box.querySelector("#grGalPopNow");
    function galPopHide() { galPop.hidden = true; gal.classList.remove("gr-need"); }
    function galPopShow(txt) {
      galPopNow.textContent = txt; galPop.hidden = false; gal.classList.add("gr-need");
      try { gal.closest(".gr-galrow").scrollIntoView({ behavior: "smooth", block: "center" }); } catch (e) {}
    }
    box.querySelector("#grGalPopX").addEventListener("click", galPopHide);
    gal.addEventListener("change", function () { galPopHide(); try { localStorage.setItem("nms_translator_gal", gal.value); } catch (e) {} render(); });

    // reading
    var stage = box.querySelector("#grStage"), cv = box.querySelector("#grCanvas"), noteEl = box.querySelector("#grNote");
    function note(s) { noteEl.textContent = s; noteEl.parentNode.hidden = false; }
    var cur = null, drag = null;
    box.querySelector("#grRmPic").addEventListener("click", function () { cur = null; drag = null; stage.hidden = true; box.querySelector("#grRescan").hidden = true; noteEl.textContent = ""; });
    /* ---- several pictures at once (2026-11-30): each one is read on its own and listed with its address,
       galaxy and planet. "Check" loads one into the editor above so a glyph can be fixed. Nothing leaves the device
       except the hex sent to the Almanac lookup. ---- */
    var batchEl = box.querySelector("#grBatch"), rows = [], bBusy = false, bQueue = [], B_ALM = {}, B_MAX = 12, editing = false;
    function bMode() { box.classList.toggle("gr-listmode", rows.length > 0 && !editing); }
    function handleFiles(list) {
      var imgs = [].slice.call(list || []).filter(function (f) { return /^image\//.test(f.type); });
      if (!imgs.length) return;
      if (imgs.length === 1 && !rows.length) return handleFile(imgs[0]);
      rescanB.hidden = true; stage.hidden = true; cur = null; drag = null; noteEl.textContent = "";
      var room = Math.max(0, B_MAX - rows.length - bQueue.length), take = imgs.slice(0, room);
      take.forEach(function (f) { bQueue.push(f); });
      if (imgs.length > take.length) note("Up to " + B_MAX + " pictures at a time. The rest were skipped.");
      pump();
    }
    function bGalText(row) { return GALAXIES ? (row.g + 1) + " · " + GN(row.g) : String(row.g + 1); }
    function bRender() {
      batchEl.hidden = !rows.length; batchEl.textContent = ""; bMode();
      if (!rows.length) return;
      var okN = rows.filter(function (r) { return r.st === "ok"; }).length, busyN = rows.filter(function (r) { return r.st === "reading"; }).length;
      var head = pEl("div", null, "gr-bhead");
      head.appendChild(pEl("span", busyN ? "Reading " + (rows.length - busyN + 1) + " of " + rows.length + "…" : rows.length + " pictures · " + okN + " read" + (rows.length - okN ? " · " + (rows.length - okN) + " to check" : ""), "gr-lbl"));
      var hb = pEl("div", null, "gr-bhead-btns");
      [["Copy list", "copy"], ["CSV", "csv"], ["Clear list", "clear"]].forEach(function (b) { var x = pEl("button", b[0], "gr-bmini"); x.type = "button"; x.dataset.act = b[1]; hb.appendChild(x); });
      head.appendChild(hb); batchEl.appendChild(head);
      rows.forEach(function (row, i) {
        var d = pEl("div", null, "gr-brow" + (row.st === "ok" ? "" : row.st === "reading" ? " busy" : " warn")); d.dataset.i = i;
        var th = document.createElement("img"); th.className = "gr-bthumb"; th.src = row.url; th.alt = "Screenshot " + (i + 1); d.appendChild(th);
        var m = pEl("div", null, "gr-bmain");
        m.appendChild(pEl("div", row.st === "reading" ? "Reading…" : row.hex || "No glyphs found", "gr-bhex")).setAttribute("translate", "no");
        if (row.addr) {
          var gs = pEl("div", null, "gr-bglyphs"); gs.setAttribute("translate", "no");
          row.addr.forEach(function (k, j) { var gi2 = document.createElement("img"); gi2.src = BASE + "g-" + HEX[k] + ".png"; gi2.alt = NAMES[k] + " (" + HEX[k] + ")"; if (row.conf[j] != null && row.conf[j] < 0.5) gi2.className = "unsure"; gs.appendChild(gi2); });
          m.appendChild(gs);
          m.appendChild(pEl("div", bGalText(row) + (row.assumed ? " (assumed)" : ""), "gr-bsub"));
          if (row.st === "unsure") m.appendChild(pEl("div", "Not sure about this read. Tap Check.", "gr-bsub gr-bwarn"));
          else if (row.unsure) m.appendChild(pEl("div", row.unsure + " glyph" + (row.unsure > 1 ? "s" : "") + " marked amber. Tap Check.", "gr-bsub gr-bwarn"));
          if (row.planet && row.planet !== "none") m.appendChild(pEl("div", (row.planet.name || "Unnamed") + (row.planet.desc ? " · " + row.planet.desc : ""), "gr-bsub gr-bplanet"));
          else if (row.planet === "none") m.appendChild(pEl("div", "No planet in the Almanac at this address.", "gr-bsub"));
          if (row.pets && row.pets.length) {
            var pl2 = pEl("div", "Pet: ", "gr-bsub gr-bpet");
            petRows(row.pets).slice(0, 2).forEach(function (o, n) { var pt = o.m; if (n) pl2.appendChild(document.createTextNode(" · ")); var pa = pEl("a", (pt[1] || "Pet") + " (Xenodex #" + pt[0] + ")" + (o.n > 1 ? " \u00d7" + o.n : "")); pa.href = XEN + "?tab=pets&id=" + pt[0] + "&ref=nmshub-map"; pa.target = "_blank"; pa.rel = "noopener"; pa.setAttribute("translate", "no"); pl2.appendChild(pa); });
            m.appendChild(pl2);
          }
        } else if (row.st !== "reading") m.appendChild(pEl("div", "Tap Check, then drag a box round the 12 glyphs.", "gr-bsub gr-bwarn"));
        d.appendChild(m);
        if (row.st !== "reading") {
          var bt = pEl("div", null, "gr-bbtns");
          var c = pEl("button", "Check", "gr-bmini"); c.type = "button"; c.dataset.act = "check"; bt.appendChild(c);
          if (row.addr && row.st !== "none") {
            var a = pEl("a", "Map", "gr-bmini"); a.href = MAP + "?arrival=1&addr=" + row.hex + "&galaxy=" + row.g; a.target = "_blank"; a.rel = "noopener"; bt.appendChild(a);
            if (CFG.onDial) { var dl = pEl("button", CFG.dialRowLabel || "Dial it", "gr-bmini" + (CFG.dialPulse ? " gr-gold" : "")); dl.type = "button"; dl.dataset.act = "dial"; bt.appendChild(dl); }
          }
          d.appendChild(bt);
        }
        batchEl.appendChild(d);
      });
      var cr = pEl("div", "Planet data: ", "gr-bcredit"); var al = pEl("a", "NMS Almanac"); al.href = "https://nmsalmanac.com"; al.target = "_blank"; al.rel = "noopener"; cr.appendChild(al);
      if (rows.some(function (r) { return r.pets && r.pets.length; })) {
        cr.appendChild(document.createTextNode(" · ")); cr.appendChild(document.createTextNode("Pet data: ")); var xa = pEl("a", "Xenodex"); xa.href = XEN + "?tab=pets&ref=nmshub-map"; xa.target = "_blank"; xa.rel = "noopener"; xa.setAttribute("translate", "no"); cr.appendChild(xa); cr.appendChild(document.createTextNode(" · ")); cr.appendChild(pEl("span", "Opens in a new page", "gr-newpage"));
      }
      batchEl.appendChild(cr);
    }
    function pump() {
      if (bBusy || !bQueue.length) { bRender(); return; }
      bBusy = true; var f = bQueue.shift();
      var row = { url: URL.createObjectURL(f), g: hasHome ? home : 0, assumed: true, st: "reading" };
      rows.push(row); bRender();
      function done() { bBusy = false; bRender(); if (row.addr) bPlanet(row); pump(); }
      var im = new Image();
      im.onerror = function () { row.st = "none"; done(); };
      im.onload = function () {
        row.im = im;
        loadTemplates(BASE).then(function () {
          var src = imageToData(im, 1400); row.src = { canvas: src.canvas, scale: src.scale };
          var r = readFromImageData(src.data, { crop: false });
          if (r && r.score < 0.68) r = null;
          row.r = r;
          if (!r) { row.st = "none"; return; }
          row.addr = r.glyphs.map(function (g) { return g.k; }); row.conf = r.glyphs.map(function (g) { return g.conf; });
          row.hex = row.addr.map(function (k) { return HEX[k]; }).join("");
          row.unsure = r.glyphs.filter(function (g) { return g.conf < 0.5; }).length;
          row.st = r.score < 0.75 ? "unsure" : "ok";
          bRender();
          if (!GALAXIES) return;
          return readGalaxy(src.canvas, rowBox(r.boxes), GALAXIES).then(function (gx) { if (gx >= 0) { row.g = gx; row.assumed = false; } }).catch(function () {});
        }).catch(function () { row.st = "none"; }).then(done);
      };
      im.src = row.url;
    }
    function bPlanet(row) {
      var hex = row.hex, k = row.g + ":" + hex, P = parseInt(hex.charAt(0), 16);
      (B_ALM[k] || (B_ALM[k] = fetch(MAP + ".netlify/functions/almanac?addr=" + hex + "&galaxy=" + row.g).then(function (r) { return r.json(); }).catch(function () { return { ok: false }; })))
        .then(function (a) {
          var body = null; ((a && a.bodies) || []).forEach(function (b) { if (b.p === P) body = b; });
          row.planet = body ? { name: body.name, desc: body.desc } : (a && a.ok && a.found === false ? "none" : null);
          bRender();
          xenPets().then(function (list) {
            var hits = petsFor(list, hex, row.g, [body && body.name, body && body.gameName]);
            if (hits.length) { row.pets = hits; bRender(); }
          });
        });
    }
    function bCheck(row) {
      if (!row.r) { editing = true; bMode(); cur = null; runRead(row.im); }
      else {
        editing = true; bMode(); cur = { im: row.im, src: row.src }; stage.hidden = false; draw(row.r, [0, 0], 1);
        addr = row.addr.slice(); conf = row.conf.slice(); gal.value = row.g; galPopHide(); render();
        note(row.assumed ? "No galaxy name in this picture, so " + bGalText(row) + " is assumed. Change it below if it is wrong." : "Loaded. Check the glyphs match your screenshot, then open it on the map.");
      }
      try { stage.scrollIntoView({ behavior: "smooth", block: "start" }); } catch (e) {}
    }
    function bLines() { return rows.filter(function (r) { return r.hex; }).map(function (r) { return [r.hex, (r.g + 1) + " " + (GALAXIES ? GALAXIES[r.g] : ""), r.planet && r.planet.name ? r.planet.name : ""]; }); }
    batchEl.addEventListener("click", function (e) {
      var b = e.target.closest("[data-act]"); if (!b) return;
      var act = b.dataset.act, rowEl = b.closest(".gr-brow"), row = rowEl ? rows[+rowEl.dataset.i] : null;
      if (act === "check" && row) bCheck(row);
      else if (act === "dial" && row && CFG.onDial) CFG.onDial(row.hex, row.g);
      else if (act === "copy") {
        var txt = bLines().map(function (l) { return l.join("\t"); }).join("\n");
        (navigator.clipboard ? navigator.clipboard.writeText(txt) : Promise.reject()).then(function () { b.textContent = "Copied"; setTimeout(function () { b.textContent = "Copy list"; }, 1500); }).catch(function () {});
      } else if (act === "csv") {
        var csv = "address,galaxy,planet\n" + bLines().map(function (l) { return l.map(function (v) { return '"' + String(v).replace(/"/g, '""') + '"'; }).join(","); }).join("\n");
        var u = URL.createObjectURL(new Blob([csv], { type: "text/csv" })), a = document.createElement("a"); a.href = u; a.download = "portal-addresses.csv"; document.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(u); }, 2000);
      } else if (act === "clear") { rows.forEach(function (r) { URL.revokeObjectURL(r.url); }); rows = []; bQueue = []; editing = false; bRender(); }
    });
    function handleFile(file) {
      if (!file || !/^image\//.test(file.type)) return;
      rescanB.hidden = true;
      var url = URL.createObjectURL(file), im = new Image();
      im.onload = function () { URL.revokeObjectURL(url); runRead(im); };
      im.src = url;
    }
    function runRead(im, crop) {
      stage.hidden = false; note("Scanning for glyphs…");
      loadTemplates(BASE).then(function () {
        var src = imageToData(im, 1400);
        cur = { im: im, src: src };
        var data = src.data, off = [0, 0], cropK = 1;
        if (crop) {
          var x0 = Math.max(0, Math.round(Math.min(crop[0], crop[2]))), y0 = Math.max(0, Math.round(Math.min(crop[1], crop[3])));
          var x1 = Math.min(data.width, Math.round(Math.max(crop[0], crop[2]))), y1 = Math.min(data.height, Math.round(Math.max(crop[1], crop[3])));
          var cw = Math.max(4, x1 - x0), ch = Math.max(4, y1 - y0), k = Math.max(1, Math.min(4, 110 / ch));
          var up = document.createElement("canvas"); up.width = Math.round(cw * k); up.height = Math.round(ch * k);
          var ux = up.getContext("2d"); ux.imageSmoothingQuality = "high"; ux.drawImage(src.canvas, x0, y0, cw, ch, 0, 0, up.width, up.height);
          data = ux.getImageData(0, 0, up.width, up.height); off = [x0, y0]; cropK = k;
        }
        var r = readFromImageData(data, { crop: !!crop });
        if (r && r.score < 0.68) r = null;
        draw(r, off, cropK);
        if (!r || r.score < 0.75) {
          note(r ? "Not sure about this one. Drag a box around just the 12 glyphs to read them again, or fix glyphs by tapping them." : "Couldn’t find 12 glyphs in a row. Drag a box around them on the picture, or tap them in below.");
        } else {
          var unsure = r.glyphs.filter(function (g) { return g.conf < 0.5; }).length;
          note(unsure ? "Read it · " + unsure + " glyph" + (unsure > 1 ? "s" : "") + " marked amber: please check " + (unsure > 1 ? "them" : "it") + " against your screenshot." : "Read it! Check the glyphs match, then open it on the map.");
        }
        if (r) {
          addr = r.glyphs.map(function (g) { return g.k; }); conf = r.glyphs.map(function (g) { return g.conf; }); render();
          var bx = rowBox(r.boxes); galaxyFrom(src.canvas, [bx[0] / cropK + off[0], bx[1] / cropK + off[1], bx[2] / cropK + off[0], bx[3] / cropK + off[1]]);
        }
      }).catch(function () { note("Couldn’t load the glyph shapes. Check your connection and try again."); });
    }
    function rowBox(bs) { var b = [1e9, 1e9, -1, -1]; bs.forEach(function (q) { b[0] = Math.min(b[0], q[0]); b[1] = Math.min(b[1], q[1]); b[2] = Math.max(b[2], q[2]); b[3] = Math.max(b[3], q[3]); }); return b; }
    var galGen = 0;
    function galaxyFrom(canvas, box) {
      if (!GALAXIES) return;
      var my = ++galGen, before = noteEl.textContent, hg = hasHome ? home : 0;
      // never carry the previous picture's galaxy over to a new one
      gal.value = hg; galPopHide(); render();
      function fallback() {
        if (my !== galGen) return;
        var now = "Using " + (hasHome ? "your home galaxy" : "Euclid") + " for now: " + (hg + 1) + " \u00b7 " + GN(hg) + ".";
        note(before + " No galaxy name found in the picture.");
        galPopShow(now);
      }
      readGalaxy(canvas, box, GALAXIES).then(function (gx) {
        if (my !== galGen) return;
        if (gx < 0) return fallback();
        gal.value = gx; render();
        note(before + " Galaxy read from the picture: " + (gx + 1) + " \u00b7 " + GN(gx) + ".");
      }).catch(fallback);
    }
    function draw(r, off, k) {
      k = k || 1;
      var c = cur.src.canvas; cv.width = c.width; cv.height = c.height;
      var x = cv.getContext("2d"); x.drawImage(c, 0, 0);
      if (!r) return;
      x.lineWidth = Math.max(2, c.width / 400);
      r.boxes.forEach(function (b, i) {
        x.strokeStyle = r.glyphs[i].conf < 0.5 ? "#f0a500" : "#00e5ff";
        x.strokeRect(b[0] / k + off[0] - 3, b[1] / k + off[1] - 3, (b[2] - b[0]) / k + 6, (b[3] - b[1]) / k + 6);
      });
    }
    function cvPos(e) { var r = cv.getBoundingClientRect(); return [(e.clientX - r.left) / r.width * cv.width, (e.clientY - r.top) / r.height * cv.height]; }
    cv.addEventListener("pointerdown", function (e) { if (!cur) return; drag = cvPos(e).concat(cvPos(e)); cv.setPointerCapture(e.pointerId); });
    cv.addEventListener("pointermove", function (e) {
      if (!drag) return; var p = cvPos(e); drag[2] = p[0]; drag[3] = p[1];
      var x = cv.getContext("2d"); x.drawImage(cur.src.canvas, 0, 0); x.strokeStyle = "#00e5ff"; x.setLineDash([8, 6]); x.lineWidth = Math.max(2, cv.width / 400);
      x.strokeRect(drag[0], drag[1], drag[2] - drag[0], drag[3] - drag[1]); x.setLineDash([]);
    });
    cv.addEventListener("pointerup", function () {
      if (!drag) return; var d = drag; drag = null;
      if (Math.abs(d[2] - d[0]) > 20 && Math.abs(d[3] - d[1]) > 8) runRead(cur.im, d);
    });

    var file = box.querySelector("#grFile"), drop = box.querySelector("#grDrop"), cam = box.querySelector("#grCamFile");
    file.addEventListener("change", function () { handleFiles(file.files); file.value = ""; });
    cam.addEventListener("change", function () { handleFile(cam.files[0]); cam.value = ""; });
    /* ---- live camera scan (2026-10-27, Tony: shaky hands couldn't hold it still long enough).
       Like a bank card scanner: the moment the boxes turn green it snaps a quick burst of frames,
       keeps the sharpest and reads those, so it only needs a steady blink. Also a shutter button
       (with an optional 3 s timer so the tap doesn't shake it), torch, zoom and a steadiness meter.
       Every frame stays in memory on the device: nothing is saved to the gallery or uploaded. ---- */
    var live = box.querySelector("#grLive"), video = box.querySelector("#grVideo"), guide = box.querySelector("#grGuide"), lst = box.querySelector("#grLiveStatus");
    var stBar = box.querySelector("#grSteadyBar"), stT = box.querySelector("#grSteadyT"), stWrap = box.querySelector("#grSteady"), countEl = box.querySelector("#grCount");
    var zoomEl = box.querySelector("#grZoom"), zoomV = box.querySelector("#grZoomV"), torchB = box.querySelector("#grTorch"), timerB = box.querySelector("#grTimer");
    var shutB = box.querySelector("#grShutter"), rescanB = box.querySelector("#grRescan");
    var stream = null, track = null, scanning = false, busy = false, votes = [], misses = 0, grab = document.createElement("canvas");
    var hwZoom = false, torchOn = false, timerOn = false, countT = null, meterT = null, prevSmall = null, maxSharp = 0;
    try { timerOn = localStorage.getItem("nms_translator_timer") === "1"; } catch (e) {}
    function setTimerBtn() { timerB.setAttribute("aria-pressed", timerOn ? "true" : "false"); timerB.classList.toggle("on", timerOn); }
    setTimerBtn();
    // each box votes over the camera frames; needs n+ frames and frac of them agreeing in every box
    function tally(vs, n, frac) {
      if (vs.length < n) return null;
      var out = { glyphs: [], boxes: vs[vs.length - 1].boxes, score: 0 };
      for (var i = 0; i < 12; i++) {
        var cnt = {}, sum = {}, best = -1;
        vs.forEach(function (v) { var q = v.glyphs[i]; cnt[q.k] = (cnt[q.k] || 0) + 1; sum[q.k] = (sum[q.k] || 0) + q.conf; });
        Object.keys(cnt).forEach(function (k) { if (best < 0 || cnt[k] > cnt[best] || (cnt[k] === cnt[best] && sum[k] > sum[best])) best = +k; });
        if (cnt[best] < Math.ceil(vs.length * frac)) return null;
        out.glyphs.push({ k: best, conf: (sum[best] / cnt[best]) * (cnt[best] / vs.length) });
      }
      return out;
    }
    // where the 12 guide boxes are in the camera picture (the video is shown cropped to fill the screen)
    function geom() {
      var vw = video.videoWidth, vh = video.videoHeight, vr = video.getBoundingClientRect(), gr = guide.getBoundingClientRect();
      var sc = Math.max(vr.width / vw, vr.height / vh), ox = vr.left + (vr.width - vw * sc) / 2, oy = vr.top + (vr.height - vh * sc) / 2;
      var G = [(gr.left - ox) / sc, (gr.top - oy) / sc, (gr.right - ox) / sc, (gr.bottom - oy) / sc];
      var gw = G[2] - G[0], gh = G[3] - G[1];
      var g = [Math.max(0, G[0] - gw * 0.04), Math.max(0, G[1] - gh * 1.2), 0, 0];
      g[2] = Math.min(vw, G[2] + gw * 0.04) - g[0]; g[3] = Math.min(vh, G[3] + gh * 1.2) - g[1];
      if (!(g[2] > 20 && g[3] > 8)) g = [0, 0, vw, vh];
      var k = Math.min(1400 / g[2], Math.max(1, 90 / Math.max(1, gh)));
      return { G: G, g: g, k: k, cells: [(G[0] - g[0]) * k, (G[2] - g[0]) * k, (G[1] - g[1]) * k, (G[3] - g[1]) * k] };
    }
    // one frame: the guide area at reading size (+ optionally the whole picture, smaller, for the galaxy name)
    function grabFrame(q, full) {
      var c = document.createElement("canvas"); c.width = Math.round(q.g[2] * q.k); c.height = Math.round(q.g[3] * q.k);
      var cx = c.getContext("2d"); cx.imageSmoothingQuality = "high"; cx.drawImage(video, q.g[0], q.g[1], q.g[2], q.g[3], 0, 0, c.width, c.height);
      var f = { c: c, q: q, sharp: sharpOf(c, q.cells) };
      if (full) f.full = lastFrame(1400);
      return f;
    }
    // sharpness of the glyph row: average edge strength (a shaken, blurred frame scores low)
    function sharpOf(c, cells) {
      var x0 = Math.max(0, cells[0]), y0 = Math.max(0, cells[2]), w0 = Math.max(4, Math.min(c.width, cells[1]) - x0), h0 = Math.max(4, Math.min(c.height, cells[3]) - y0);
      var sw = 320, sh = Math.max(8, Math.round(h0 * sw / w0)), t = document.createElement("canvas"); t.width = sw; t.height = sh;
      var tx = t.getContext("2d"); tx.drawImage(c, x0, y0, w0, h0, 0, 0, sw, sh);
      return lapMean(tx.getImageData(0, 0, sw, sh).data, sw, sh).v;
    }
    function lapMean(d, w, h) {
      var L = new Float32Array(w * h), i, j, s = 0, n = 0;
      for (i = 0, j = 0; i < L.length; i++, j += 4) L[i] = 0.299 * d[j] + 0.587 * d[j + 1] + 0.114 * d[j + 2];
      for (var y = 1; y < h - 1; y++) for (var x = 1; x < w - 1; x++) { i = y * w + x; s += Math.abs(4 * L[i] - L[i - 1] - L[i + 1] - L[i - w] - L[i + w]); n++; }
      return { v: n ? s / n : 0, L: L };
    }
    // read a frame inside the 12 boxes; null unless it is a clean read
    function readFrame(f, minScore, minGlyph) {
      var r = null;
      try { r = readFromImageData(f.c.getContext("2d").getImageData(0, 0, f.c.width, f.c.height), { cells: f.q.cells }); } catch (e) {}
      return r && r.score >= minScore && r.glyphs.every(function (q) { return q.s >= minGlyph; }) ? r : null;
    }
    // the whole frame (kept in memory only), for the galaxy name and for a manual snap that needs a drag-box
    function lastFrame(maxW) {
      var vw = video.videoWidth, vh = video.videoHeight, s = maxW ? Math.min(1, maxW / vw) : 1;
      var c = document.createElement("canvas"); c.width = Math.round(vw * s); c.height = Math.round(vh * s);
      try { c.getContext("2d").drawImage(video, 0, 0, c.width, c.height); } catch (e) {}
      c.vs = s; return c;
    }
    // a quick burst of frames, sharpest first
    function burst(n, gap) {
      var out = [], q = geom();
      return new Promise(function (res) {
        (function one() {
          if (!scanning) return res(out);
          out.push(grabFrame(q, !out.length));
          if (out.length >= n) { out.sort(function (a, b) { return b.sharp - a.sharp; }); res(out); }
          else setTimeout(one, gap);
        })();
      });
    }
    // snap: burst, read the 3 sharpest, they (and the frame that turned the boxes green) vote
    function snapRead(seed) {
      return burst(8, 60).then(function (fr) {
        var full = fr.length ? (fr.filter(function (f) { return f.full; })[0] || {}).full : null;
        var reads = seed ? [seed] : [], best = null;
        fr.slice(0, 3).forEach(function (f) { var r = readFrame(f, 0.72, 0.55); if (r) { reads.push(r); if (!best) best = { f: f, r: r }; } });
        var vote = reads.length >= 2 ? tally(reads, 2, 0.6) : null;
        if (!vote && !seed && reads.length === 1 && reads[0].score >= 0.8) vote = reads[0];
        return { r: vote, f: best ? best.f : fr[0], full: full };
      });
    }
    function finish(r, f, full) {
      var q = f.q; stopScan(); try { navigator.vibrate && navigator.vibrate(60); } catch (e) {}
      addr = r.glyphs.map(function (g) { return g.k; }); conf = r.glyphs.map(function (g) { return g.conf; }); render();
      cur = { im: f.c, src: { canvas: f.c } }; stage.hidden = false; rescanB.hidden = false; draw(r, [0, 0], 1);
      var uns = r.glyphs.filter(function (g) { return g.conf < 0.5; }).length;
      note(uns ? "Scanned. Check the " + uns + " amber glyph" + (uns > 1 ? "s" : "") + " against the screen." : "Scanned! Check the glyphs match, then open it on the map.");
      box.querySelector("#grSlots").scrollIntoView({ block: "center", behavior: "smooth" });
      if (full) { var s2 = full.vs || 1; galaxyFrom(full, [q.G[0] * s2, q.G[1] * s2, q.G[2] * s2, q.G[3] * s2]); }
    }
    function stopScan() {
      scanning = false; busy = false;
      if (countT) { clearInterval(countT); countT = null; } countEl.hidden = true;
      if (meterT) { clearInterval(meterT); meterT = null; }
      if (stream) stream.getTracks().forEach(function (t) { t.stop(); });
      stream = null; track = null; torchOn = false; live.hidden = true; video.style.transform = "";
    }
    function scanTick() {
      if (!scanning) return;
      if (!video.videoWidth || busy) { setTimeout(scanTick, 150); return; }
      var f = grabFrame(geom(), false), r = readFrame(f, 0.8, 0.6);
      if (r) {
        // boxes go green: snap a burst straight away instead of waiting for a long steady hold
        misses = 0; votes.push(r); if (votes.length > 6) votes.shift();
        guide.classList.add("lock"); lst.textContent = "Got it. Snapping…";
        var vote = tally(votes, 3, 0.6);
        if (vote) { var full = lastFrame(1400); return finish(vote, f, full); }
        busy = true;
        snapRead(r).then(function (res) {
          busy = false; if (!scanning) return;
          if (res.r) return finish(res.r, res.f, res.full);
          lst.textContent = "Reading… hold steady"; setTimeout(scanTick, 100);
        });
        return;
      }
      // a wobble no longer throws away what was already read; only a long run of misses does
      if (++misses >= 12) votes = [];
      if (!votes.length) { guide.classList.remove("lock"); lst.textContent = "Looking for 12 glyphs… one in each box, keep it straight"; }
      setTimeout(scanTick, 120);
    }
    // shutter: snap now (or after the 3 s timer); if it still can't read the row, the sharpest frame
    // opens below so the traveller can drag a box round the glyphs, like a screenshot
    function shutter() {
      if (!scanning || busy) return;
      busy = true; lst.textContent = "Snapping…"; shutB.classList.add("go");
      setTimeout(function () { shutB.classList.remove("go"); }, 300);
      snapRead(null).then(function (res) {
        busy = false; if (!scanning) return;
        if (res.r) return finish(res.r, res.f, res.full);
        var pic = res.full || res.f.c; stopScan(); rescanB.hidden = false; runRead(pic);
      });
    }
    shutB.addEventListener("click", function () {
      if (!scanning || busy) return;
      if (countT) { clearInterval(countT); countT = null; countEl.hidden = true; return; } // tap again = cancel the timer
      if (!timerOn) return shutter();
      var n = 3; countEl.textContent = n; countEl.hidden = false; try { navigator.vibrate && navigator.vibrate(20); } catch (e) {}
      countT = setInterval(function () {
        if (--n > 0) { countEl.textContent = n; return; }
        clearInterval(countT); countT = null; countEl.hidden = true; shutter();
      }, 1000);
    });
    timerB.addEventListener("click", function () { timerOn = !timerOn; setTimerBtn(); try { localStorage.setItem("nms_translator_timer", timerOn ? "1" : "0"); } catch (e) {} });
    torchB.addEventListener("click", function () {
      if (!track) return; var want = !torchOn;
      track.applyConstraints({ advanced: [{ torch: want }] }).then(function () { torchOn = want; torchB.setAttribute("aria-pressed", want ? "true" : "false"); torchB.classList.toggle("on", want); }).catch(function () {});
    });
    // zoom: the camera's own zoom when the phone offers it, otherwise the picture is enlarged on screen
    function setZoom(v) {
      zoomV.textContent = (+v).toFixed(1) + "×";
      if (hwZoom && track) track.applyConstraints({ advanced: [{ zoom: +v }] }).catch(function () {});
      else video.style.transform = +v > 1 ? "scale(" + v + ")" : "";
    }
    zoomEl.addEventListener("input", function () { setZoom(zoomEl.value); });
    // steadiness meter: how sharp the glyph row is right now and how much the picture moved since last time
    function meterTick() {
      if (!scanning || !video.videoWidth) return;
      var q = geom(), w = 160, gw = q.G[2] - q.G[0], gh = Math.max(4, q.G[3] - q.G[1]), h = Math.max(8, Math.round(gh * w / Math.max(1, gw)));
      var t = meterTick.c || (meterTick.c = document.createElement("canvas")); t.width = w; t.height = h;
      var tx = t.getContext("2d"); try { tx.drawImage(video, q.G[0], q.G[1], gw, gh, 0, 0, w, h); } catch (e) { return; }
      var m = lapMean(tx.getImageData(0, 0, w, h).data, w, h), mv = 0;
      if (prevSmall && prevSmall.length === m.L.length) { for (var i = 0; i < m.L.length; i++) mv += Math.abs(m.L[i] - prevSmall[i]); mv /= m.L.length; }
      prevSmall = m.L; maxSharp = Math.max(maxSharp * 0.995, m.v);
      var still = Math.max(0, Math.min(1, 1 - (mv - 2) / 14)), sharp = maxSharp ? Math.max(0, Math.min(1, m.v / (maxSharp * 0.8))) : 0;
      var lvl = still * sharp, flat = maxSharp < 3; // nothing in the boxes yet: no verdict
      if (flat) lvl = 0;
      stBar.style.width = Math.round(lvl * 100) + "%";
      stWrap.className = "gr-steady " + (flat ? "" : lvl > 0.7 ? "ok" : lvl > 0.4 ? "mid" : "low");
      var lab = flat ? "Hold still" : lvl > 0.7 ? "Steady" : lvl > 0.4 ? "Hold still" : "Too shaky. Rest your elbows on something";
      if (lab !== meterTick.lab) { meterTick.lab = lab; stT.textContent = window.NMS_T ? window.NMS_T(lab) : lab; }
    }
    function startScan() {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { cam.click(); return; }
      // the overlay sits on <body> so nothing on the page (tour prompt, Calm switch) can cover the camera
      if (live.parentNode !== document.body) document.body.appendChild(live);
      live.hidden = false; lst.textContent = "Starting camera…"; votes = []; misses = 0; busy = false; prevSmall = null; maxSharp = 0;
      hwZoom = false; zoomEl.min = 1; zoomEl.max = 3; zoomEl.step = 0.1; zoomEl.value = 1; setZoom(1);
      torchB.hidden = true; torchB.classList.remove("on"); torchB.setAttribute("aria-pressed", "false");
      guide.classList.remove("lock"); stBar.style.width = "0%"; stWrap.className = "gr-steady low"; meterTick.lab = ""; stT.textContent = window.NMS_T ? window.NMS_T("Hold still") : "Hold still";
      loadTemplates(BASE).then(function () {
        return navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false });
      }).then(function (st) {
        stream = st; track = st.getVideoTracks()[0] || null;
        var caps = {}; try { caps = track && track.getCapabilities ? track.getCapabilities() : {}; } catch (e) {}
        if (caps.torch) torchB.hidden = false;
        if (caps.zoom && caps.zoom.max > caps.zoom.min) {
          hwZoom = true; zoomEl.min = caps.zoom.min; zoomEl.max = Math.min(caps.zoom.max, Math.max(caps.zoom.min * 4, 4)); zoomEl.step = caps.zoom.step || 0.1;
          zoomEl.value = caps.zoom.min; zoomV.textContent = (+caps.zoom.min).toFixed(1) + "×";
        }
        video.srcObject = st; scanning = true; return video.play();
      }).then(function () { lst.textContent = "Looking for 12 glyphs…"; setTimeout(scanTick, 300); meterT = setInterval(meterTick, 150); })
        .catch(function () { stopScan(); note("Couldn’t open the camera. allow camera access, or take a single photo instead."); stage.hidden = false; cam.click(); });
    }
    box.querySelector("#grScan").addEventListener("click", startScan);
    rescanB.addEventListener("click", startScan);
    box.querySelector("#grLiveX").addEventListener("click", stopScan);
    document.addEventListener("visibilitychange", function () { if (document.hidden && scanning) stopScan(); });
    drop.addEventListener("keydown", function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); file.click(); } });
    ["dragenter", "dragover"].forEach(function (ev) { drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.add("over"); }); });
    ["dragleave", "drop"].forEach(function (ev) { drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.remove("over"); }); });
    drop.addEventListener("drop", function (e) { handleFiles(e.dataTransfer.files); });
    document.addEventListener("paste", function (e) {
      if (!box.offsetParent) return;
      var it = [].slice.call((e.clipboardData || {}).items || []).filter(function (i) { return /^image\//.test(i.type); })[0];
      if (it) { e.preventDefault(); handleFile(it.getAsFile()); }
    });

    // share links: ?a=HEX&g=N opens the reader filled in
    var qs = new URLSearchParams(host ? "" : location.search), qa = (qs.get("a") || "").toUpperCase(), qg = parseInt(qs.get("g"), 10);
    if (!isNaN(qg)) gi = qg;
    if (/^[0-9A-F]{12}$/.test(qa)) { addr = qa.split("").map(function (c) { return HEX.indexOf(c); }); conf = addr.map(function () { return null; }); }
    render();
    if (!host && (location.hash === "#portal" || /^[0-9A-F]{12}$/.test(qa))) show(true);
    window.NMSGlyphReader.ui = { load: runRead, state: function () { return { addr: addr.slice(), conf: conf.slice(), hex: hexEl.value }; } };
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", buildUI); else buildUI();
})();
