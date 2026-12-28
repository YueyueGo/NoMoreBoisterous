'use strict';
// 界面用天气图标（内联 SVG，macOS 天气风格的柔和渐变 + 柔光 + 轻微动效）
(function () {
  let counter = 0;

  const C = {
    sunA: '#FFF7C8',
    sunB: '#FFC83A',
    ray: '#FFD866',
    moonA: '#FFF8DE',
    moonB: '#F2E0A8',
    cloudA: '#FFFFFF',
    cloudB: '#CFE2FA',
    cloudAltA: '#F2F7FF',
    cloudAltB: '#B9D0EC',
    rain: '#6CC6FF',
    snow: '#FFFFFF',
    bolt: '#FFD23F',
    line: '#DCEBFF',
  };

  const defs = (uid, a, b, id) =>
    `<linearGradient id="${id}${uid}" x1="0" y1="0" x2="0.3" y2="1">` +
    `<stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient>`;

  // 光芒必须绕「太阳自己的圆心」旋转。早先用 CSS 的 transform-origin: 32px 32px
  // （图标中心）来转，而云遮日 / 霾 / 浮尘的太阳并不在图标中心，转起来光芒会离开太阳、
  // 被 SVG 边界裁掉——在悬停卡片上就是几道黄线飘到卡片右上角。改用 SMIL 显式指定圆心。
  function rays(cx, cy, r1, r2, w, color) {
    let out = '';
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4 - Math.PI / 2;
      out += `<line x1="${(cx + Math.cos(a) * r1).toFixed(1)}" y1="${(cy + Math.sin(a) * r1).toFixed(1)}" x2="${(cx + Math.cos(a) * r2).toFixed(1)}" y2="${(cy + Math.sin(a) * r2).toFixed(1)}"/>`;
    }
    return (
      `<g stroke="${color}" stroke-width="${w}" stroke-linecap="round">` +
      `<animateTransform attributeName="transform" type="rotate" from="0 ${cx} ${cy}" to="360 ${cx} ${cy}" dur="52s" repeatCount="indefinite"/>` +
      `${out}</g>`
    );
  }

  // 圆润的云朵：左、中、右三个圆团 + 圆角底边
  function cloudGroup(uid, cls = '') {
    return `<g class="${cls}" fill="url(#cl${uid})">
      <circle cx="21.5" cy="40.5" r="10.8"/>
      <circle cx="34" cy="32.5" r="14.2"/>
      <circle cx="46" cy="40" r="10.2"/>
      <rect x="19.5" y="39" width="29" height="11.8" rx="5.9"/>
    </g>`;
  }

  function build(code, opts = {}) {
    const uid = `w${++counter}`;
    const c = String(code || 'CLOUDY').toUpperCase();
    const parts = [];
    parts.push(
      `<defs>
        ${defs(uid, C.sunA, C.sunB, 'su')}
        ${defs(uid, C.moonA, C.moonB, 'mo')}
        ${defs(uid, C.cloudA, C.cloudB, 'cl')}
        ${defs(uid, C.cloudAltA, C.cloudAltB, 'ca')}
        <radialGradient id="gl${uid}" cx="50%" cy="50%" r="50%">
          <stop offset="0" stop-color="#FFE27A" stop-opacity="0.5"/>
          <stop offset="0.55" stop-color="#FFD45E" stop-opacity="0.18"/>
          <stop offset="1" stop-color="#FFD45E" stop-opacity="0"/>
        </radialGradient>
        <radialGradient id="mg${uid}" cx="50%" cy="50%" r="50%">
          <stop offset="0" stop-color="#CFE0FF" stop-opacity="0.40"/>
          <stop offset="0.55" stop-color="#CFE0FF" stop-opacity="0.14"/>
          <stop offset="1" stop-color="#CFE0FF" stop-opacity="0"/>
        </radialGradient>
        <mask id="cut${uid}" maskUnits="userSpaceOnUse">
          <rect x="0" y="0" width="64" height="64" fill="#fff"/>
          <circle cx="${c.includes('NIGHT') ? 46 : 43}" cy="${c.includes('NIGHT') ? 22 : 21}" r="16.5" fill="#000"/>
        </mask>
      </defs>`,
    );

    // 光晕圆必须完整落在 0..64 视口内，否则会被 SVG 边界硬裁成方块（月光光晕最明显）。
    // 按圆心到四边的距离限制半径，保留少量余量让渐变在外缘自然衰减到 0。
    const haloR = (cx, cy, r, k) =>
      Math.min(r * k, cx - 0.5, 64 - cx - 0.5, cy - 0.5, 64 - cy - 0.5);
    const sunCore = (cx, cy, r) =>
      `<circle cx="${cx}" cy="${cy}" r="${haloR(cx, cy, r, 1.95)}" fill="url(#gl${uid})"/>` +
      `<circle cx="${cx}" cy="${cy}" r="${r}" fill="url(#su${uid})"/>`;
    const moonCore = (cx, cy, r, path) =>
      `<circle cx="${cx}" cy="${cy}" r="${haloR(cx, cy, r, 1.9)}" fill="url(#mg${uid})"/><path d="${path}" fill="url(#mo${uid})"/>`;

    const wrap = (inner) =>
      `<g filter="url(#ds${uid})">${inner}</g>`;

    parts.push(
      `<filter id="ds${uid}" x="-20%" y="-20%" width="140%" height="150%">` +
        `<feDropShadow dx="0" dy="2.2" stdDeviation="2.2" flood-color="#0B2E63" flood-opacity="0.28"/></filter>`,
    );

    switch (c) {
      case 'CLEAR_DAY':
      case 'CLEAR':
        parts.push(wrap(rays(32, 32, 17.5, 24.5, 4.4, C.ray) + sunCore(32, 32, 11.6)));
        break;

      case 'CLEAR_NIGHT':
        parts.push(
          wrap(
            moonCore(
              32,
              32,
              22,
              'M40.5 12.5a20.5 20.5 0 1 0 10.4 34.8A23 23 0 0 1 40.5 12.5z',
            ),
          ),
        );
        break;

      case 'PARTLY_CLOUDY_DAY':
      case 'PARTLY_CLOUDY':
        parts.push(wrap(rays(43, 21, 12.5, 17.5, 3.3, C.ray) + sunCore(43, 21, 8.4)));
        parts.push(`<g filter="url(#ds${uid})"><g mask="url(#cut${uid})" transform="translate(-2,6)">${cloudGroup(uid)}</g></g>`);
        break;

      case 'PARTLY_CLOUDY_NIGHT':
        parts.push(
          wrap(
            moonCore(47, 18, 12.5, 'M49 12a13.5 13.5 0 1 0 6.4 23.4A15.4 15.4 0 0 1 49 12z'),
          ),
        );
        parts.push(`<g filter="url(#ds${uid})"><g mask="url(#cut${uid})" transform="translate(-2,6)">${cloudGroup(uid)}</g></g>`);
        break;

      case 'LIGHT_RAIN':
      case 'MODERATE_RAIN':
      case 'HEAVY_RAIN':
      case 'STORM_RAIN':
      case 'RAIN': {
        const n = c === 'LIGHT_RAIN' ? 2 : c === 'MODERATE_RAIN' ? 3 : 4;
        const xs = n === 2 ? [26, 40] : n === 3 ? [24, 33, 42] : [23, 31, 39, 47];
        parts.push(wrap(`<g transform="translate(0,-7)">${cloudGroup(uid)}</g>`));
        parts.push(
          `<g stroke="${C.rain}" stroke-width="4.2" stroke-linecap="round" class="wc-rain">` +
            xs.map((x) => `<line x1="${x}" y1="45" x2="${x - 2.6}" y2="55"/>`).join('') +
            '</g>',
        );
        break;
      }

      case 'LIGHT_SNOW':
      case 'MODERATE_SNOW':
      case 'HEAVY_SNOW':
      case 'STORM_SNOW':
      case 'SNOW': {
        const xs = c === 'LIGHT_SNOW' || c === 'SNOW' ? [26, 42] : [22, 32, 42];
        parts.push(wrap(`<g transform="translate(0,-7)">${cloudGroup(uid)}</g>`));
        const flakes = xs
          .map(
            (x, i) =>
              `<g transform="translate(${x},${50 + (i % 2) * 3})" stroke="${C.snow}" stroke-width="3.2" stroke-linecap="round">` +
              '<line x1="-4.4" y1="0" x2="4.4" y2="0"/><line x1="0" y1="-4.4" x2="0" y2="4.4"/>' +
              '<line x1="-3.2" y1="-3.2" x2="3.2" y2="3.2"/><line x1="3.2" y1="-3.2" x2="-3.2" y2="3.2"/></g>',
          )
          .join('');
        parts.push(flakes);
        break;
      }

      case 'THUNDER':
      case 'STORM':
        parts.push(wrap(`<g transform="translate(0,-9)">${cloudGroup(uid)}</g>`));
        parts.push(`<path d="M35 40 L25 54 h7 l-4 10 14 -15 h-8 l6 -9z" fill="${C.bolt}" class="wc-bolt"/>`);
        break;

      case 'FOG':
        parts.push(wrap(`<g transform="translate(0,-11)">${cloudGroup(uid)}</g>`));
        parts.push(
          `<g stroke="${C.line}" stroke-width="4.8" stroke-linecap="round" class="wc-fog">` +
            '<line x1="17" y1="49" x2="47" y2="49"/><line x1="23" y1="58" x2="41" y2="58"/></g>',
        );
        break;

      case 'LIGHT_HAZE':
      case 'MODERATE_HAZE':
      case 'HEAVY_HAZE':
      case 'HAZE':
        parts.push(wrap(rays(32, 26, 15, 21, 3.6, C.ray) + sunCore(32, 26, 9.8)));
        parts.push(
          `<g stroke="${C.line}" stroke-width="4.4" stroke-linecap="round" class="wc-fog">` +
            '<line x1="14" y1="48" x2="50" y2="48"/><line x1="20" y1="57" x2="44" y2="57"/></g>',
        );
        break;

      case 'DUST':
      case 'SAND':
        parts.push(wrap(rays(32, 25, 14.5, 20.5, 3.5, C.ray) + sunCore(32, 25, 9.2)));
        parts.push(
          `<g stroke="${C.line}" stroke-width="4.2" stroke-linecap="round" class="wc-fog">` +
            '<line x1="14" y1="47" x2="50" y2="47"/></g>' +
            `<g fill="${C.line}"><circle cx="24" cy="57" r="2.6"/><circle cx="33" cy="59" r="2.6"/><circle cx="42" cy="56" r="2.6"/></g>`,
        );
        break;

      case 'WIND':
        parts.push(
          `<g stroke="${C.line}" stroke-width="4.6" stroke-linecap="round" fill="none" filter="url(#ds${uid})">` +
            '<path d="M12 24 H43 a6 6 0 1 0 -6 -6"/>' +
            '<path d="M12 36 H52"/>' +
            '<path d="M12 48 H40 a6 6 0 1 1 -6 6"/></g>',
        );
        break;

      default:
        parts.push(wrap(cloudGroup(uid)));
    }

    const size = opts.size || 64;
    return `<svg class="wx-icon ${opts.cls || ''}" width="${size}" height="${size}" viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">${parts.join('')}</svg>`;
  }

  window.WeatherIcons = { build };
})();
