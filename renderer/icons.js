'use strict';
// 界面用天气图标（内联 SVG，带柔和渐变与轻微动效）
(function () {
  let counter = 0;

  const C = {
    sun: ['#FFE39A', '#FFB224'],
    moon: ['#F0F6FF', '#C3D6F2'],
    cloud: ['#FFFFFF', '#C4D6EC'],
    cloudAlt: ['#DCE8F7', '#A6BBD6'],
    rain: '#79C7FF',
    snow: '#E8F5FF',
    bolt: '#FFD24E',
    line: '#B9CCE3',
  };

  const defs = (uid, a, b, id) =>
    `<linearGradient id="${id}${uid}" x1="0" y1="0" x2="0.35" y2="1">` +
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
      `<animateTransform attributeName="transform" type="rotate" from="0 ${cx} ${cy}" to="360 ${cx} ${cy}" dur="46s" repeatCount="indefinite"/>` +
      `${out}</g>`
    );
  }

  function cloudGroup(uid, cls = '') {
    return `<g class="${cls}" fill="url(#cl${uid})">
      <circle cx="23" cy="39" r="10"/>
      <circle cx="35" cy="31" r="13"/>
      <circle cx="46" cy="39" r="9.5"/>
      <rect x="21" y="40" width="26" height="10" rx="5"/>
    </g>`;
  }

  function build(code, opts = {}) {
    const uid = `w${++counter}`;
    const c = String(code || 'CLOUDY').toUpperCase();
    const parts = [];
    parts.push(
      `<defs>
        ${defs(uid, C.sun[0], C.sun[1], 'su')}
        ${defs(uid, C.moon[0], C.moon[1], 'mo')}
        ${defs(uid, C.cloud[0], C.cloud[1], 'cl')}
        ${defs(uid, C.cloudAlt[0], C.cloudAlt[1], 'ca')}
        <mask id="cut${uid}" maskUnits="userSpaceOnUse">
          <rect x="0" y="0" width="64" height="64" fill="#fff"/>
          <circle cx="${c.includes('NIGHT') ? 46 : 43}" cy="${c.includes('NIGHT') ? 22 : 21}" r="16.5" fill="#000"/>
        </mask>
      </defs>`,
    );

    const sunCore = (cx, cy, r) => `<circle cx="${cx}" cy="${cy}" r="${r}" fill="url(#su${uid})"/>`;

    switch (c) {
      case 'CLEAR_DAY':
      case 'CLEAR':
        parts.push(rays(32, 32, 18, 25.5, 4.6, `url(#su${uid})`), sunCore(32, 32, 12));
        break;

      case 'CLEAR_NIGHT':
        parts.push(`<path d="M41.5 13.5a20.5 20.5 0 1 0 9.2 34.6A23 23 0 0 1 41.5 13.5z" fill="url(#mo${uid})"/>`);
        break;

      case 'PARTLY_CLOUDY_DAY':
      case 'PARTLY_CLOUDY':
        parts.push(rays(43, 21, 13, 18, 3.4, `url(#su${uid})`), sunCore(43, 21, 8.6));
        parts.push(`<g mask="url(#cut${uid})" transform="translate(-2,6)">${cloudGroup(uid)}</g>`);
        break;

      case 'PARTLY_CLOUDY_NIGHT':
        parts.push(`<path d="M49 12a13.5 13.5 0 1 0 6.4 23.4A15.4 15.4 0 0 1 49 12z" fill="url(#mo${uid})"/>`);
        parts.push(`<g mask="url(#cut${uid})" transform="translate(-2,6)">${cloudGroup(uid)}</g>`);
        break;

      case 'LIGHT_RAIN':
      case 'MODERATE_RAIN':
      case 'HEAVY_RAIN':
      case 'STORM_RAIN':
      case 'RAIN': {
        const n = c === 'LIGHT_RAIN' ? 2 : c === 'MODERATE_RAIN' ? 3 : 4;
        const xs = n === 2 ? [26, 40] : n === 3 ? [24, 33, 42] : [23, 31, 39, 47];
        parts.push(`<g transform="translate(0,-7)">${cloudGroup(uid)}</g>`);
        parts.push(
          `<g stroke="${C.rain}" stroke-width="4.4" stroke-linecap="round" class="wc-rain">` +
            xs.map((x) => `<line x1="${x}" y1="45" x2="${x - 3}" y2="55"/>`).join('') +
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
        parts.push(`<g transform="translate(0,-7)">${cloudGroup(uid)}</g>`);
        const flakes = xs
          .map(
            (x, i) =>
              `<g transform="translate(${x},${50 + (i % 2) * 3})" stroke="${C.snow}" stroke-width="2.6" stroke-linecap="round">` +
              '<line x1="-4" y1="0" x2="4" y2="0"/><line x1="0" y1="-4" x2="0" y2="4"/>' +
              '<line x1="-3" y1="-3" x2="3" y2="3"/><line x1="3" y1="-3" x2="-3" y2="3"/></g>',
          )
          .join('');
        parts.push(flakes);
        break;
      }

      case 'THUNDER':
      case 'STORM':
        parts.push(`<g transform="translate(0,-9)">${cloudGroup(uid)}</g>`);
        parts.push(`<path d="M35 40 L25 54 h7 l-4 10 14 -15 h-8 l6 -9z" fill="${C.bolt}" class="wc-bolt"/>`);
        break;

      case 'FOG':
        parts.push(`<g transform="translate(0,-11) scale(1)">${cloudGroup(uid)}</g>`);
        parts.push(
          `<g stroke="${C.line}" stroke-width="5" stroke-linecap="round" class="wc-fog">` +
            '<line x1="17" y1="49" x2="47" y2="49"/><line x1="23" y1="58" x2="41" y2="58"/></g>',
        );
        break;

      case 'LIGHT_HAZE':
      case 'MODERATE_HAZE':
      case 'HEAVY_HAZE':
      case 'HAZE':
        parts.push(rays(32, 26, 15.5, 21.5, 3.8, `url(#su${uid})`), sunCore(32, 26, 10));
        parts.push(
          `<g stroke="${C.line}" stroke-width="4.6" stroke-linecap="round" class="wc-fog">` +
            '<line x1="14" y1="48" x2="50" y2="48"/><line x1="20" y1="57" x2="44" y2="57"/></g>',
        );
        break;

      case 'DUST':
      case 'SAND':
        parts.push(rays(32, 25, 15, 21, 3.6, `url(#su${uid})`), sunCore(32, 25, 9.5));
        parts.push(
          `<g stroke="${C.line}" stroke-width="4.4" stroke-linecap="round" class="wc-fog">` +
            '<line x1="14" y1="47" x2="50" y2="47"/></g>' +
            `<g fill="${C.line}"><circle cx="24" cy="57" r="2.6"/><circle cx="33" cy="59" r="2.6"/><circle cx="42" cy="56" r="2.6"/></g>`,
        );
        break;

      case 'WIND':
        parts.push(
          `<g stroke="${C.line}" stroke-width="4.6" stroke-linecap="round" fill="none">` +
            '<path d="M12 24 H43 a6 6 0 1 0 -6 -6"/>' +
            '<path d="M12 36 H52"/>' +
            '<path d="M12 48 H40 a6 6 0 1 1 -6 6"/></g>',
        );
        break;

      default:
        parts.push(cloudGroup(uid));
    }

    const size = opts.size || 64;
    return `<svg class="wx-icon ${opts.cls || ''}" width="${size}" height="${size}" viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">${parts.join('')}</svg>`;
  }

  window.WeatherIcons = { build };
})();
