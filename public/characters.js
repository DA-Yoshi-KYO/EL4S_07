// 子どもと母親のモデル（SVG）。表情は <svg data-mood="0〜3" data-mother="smile / glare / shadow / angry"> を変えるだけで切り替わる
// data-mood は子どもの表情。0:いまいち 1:少し笑顔 2:笑顔 3:おびえる（切り替えのCSSは style.css の「表情」）
// どのモデルも足元の中央を (0,0) として描いている
const SKIN = '#ffdcc0';
const INK = '#3b2a25';
const KID_SCALE = { preschool: 0.72, elementary: 0.82, junior: 0.92, high: 1 };

const line = (d, width = 3, color = INK) => `<path d="${d}" fill="none" stroke="${color}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"/>`;

// 髪型：back は頭の後ろ、front は前髪
const HAIR = {
  short: { back: '<circle cy="-142" r="37"/>', front: '<path d="M-35-138Q-36-178 0-179Q36-178 35-138Q28-158 12-160Q-18-158-35-138Z"/>' },
  spiky: { back: '<circle cy="-142" r="36"/>', front: '<path d="M-36-136L-44-158L-32-160L-32-180L-14-174L-2-190L10-175L28-182L30-162L44-158L36-136L24-156L12-146L2-158L-10-146L-20-157Z"/>' },
  bob: { back: '<path d="M-40-110Q-46-180 0-181Q46-180 40-110Z"/>', front: '<path d="M-35-142Q-32-177 0-177Q32-177 35-142Q0-158-35-142Z"/>' },
  long: { back: '<path d="M-40-76Q-48-181 0-181Q48-181 40-76Z"/>', front: '<path d="M-35-134Q-34-177 0-177Q34-177 35-134Q24-150 4-167Q-18-148-35-134Z"/>' },
  twin: { back: '<circle cy="-142" r="37"/><ellipse cx="-45" cy="-130" rx="12" ry="27"/><ellipse cx="45" cy="-130" rx="12" ry="27"/>', front: '<path d="M-35-138Q-34-177 0-177Q34-177 35-138Q22-158 0-150Q-22-158-35-138Z"/>' },
};

function kidModel({ color, hair, group }) {
  const h = HAIR[hair] || HAIR.short;
  const sleeve = (d, x, y) => `${line(d, 14, color)}<circle cx="${x}" cy="${y}" r="7" fill="${SKIN}"/>`;
  return `<g transform="translate(56 208) scale(${KID_SCALE[group] || 0.85})"><g class="kid-body">
    <g fill="#5a3a2a">${h.back}</g>
    ${line('M-11-46V-8M11-46V-8', 13, '#46506b')}
    <ellipse cx="-13" cy="-4" rx="12" ry="6" fill="${INK}"/><ellipse cx="13" cy="-4" rx="12" ry="6" fill="${INK}"/>
    <path d="M-21-104Q0-112 21-104L26-42Q0-35-26-42Z" fill="${color}"/>
    <g class="m m0 m1">${sleeve('M-22-95L-33-66', -35, -59)}${sleeve('M22-95L33-66', 35, -59)}</g>
    <g class="m m2">${sleeve('M-22-95L-44-112', -50, -117)}${sleeve('M22-95L44-112', 50, -117)}</g>
    <circle cy="-139" r="34" fill="${SKIN}"/>
    <g fill="#5a3a2a">${h.front}</g>
    <g class="m m0">
      ${line('M-21-140H-8M8-140H21')}${line('M-20-149L-8-147M20-149L8-147', 2.5)}
      <path d="M-18-139a4 5 0 0 0 8 0ZM10-139a4 5 0 0 0 8 0Z" fill="${INK}"/>
      ${line('M-8-119Q0-125 8-119')}
    </g>
    <g class="m m1">
      <ellipse cx="-14" cy="-137" rx="4" ry="5" fill="${INK}"/><ellipse cx="14" cy="-137" rx="4" ry="5" fill="${INK}"/>
      ${line('M-8-123Q0-117 8-123')}
    </g>
    <g class="m m2">
      <ellipse cx="-22" cy="-127" rx="7" ry="4.5" fill="#ff9b94"/><ellipse cx="22" cy="-127" rx="7" ry="4.5" fill="#ff9b94"/>
      ${line('M-21-135Q-14-145-7-135M7-135Q14-145 21-135', 3.5)}
      <path d="M-13-127H13Q12-109 0-109Q-12-109-13-127Z" fill="#a8322f"/><path d="M-7-113Q0-118 7-113Q0-107-7-113Z" fill="#ff9b94"/>
    </g>
    <g class="m m3">
      <path d="M-33-150Q-30-177 0-177Q30-177 33-150Z" fill="#5b7fc4" opacity=".45"/>
      ${line('M-20-166V-152M-12-168V-154M-4-169V-155M4-169V-155M12-168V-154M20-166V-152', 2, '#3d5a99')}
      <circle cx="-14" cy="-137" r="8" fill="#fff" stroke="${INK}" stroke-width="2"/><circle cx="14" cy="-137" r="8" fill="#fff" stroke="${INK}" stroke-width="2"/>
      <circle cx="-11" cy="-137" r="3" fill="${INK}"/><circle cx="17" cy="-137" r="3" fill="${INK}"/>
      <path d="M-11-123H11V-113H-11Z" fill="#fff" stroke="${INK}" stroke-width="2.5"/>${line('M-11-118H11M-4-123V-113M4-123V-113', 1.5)}
      ${sleeve('M-22-95L-40-92L-31-112', -30, -116)}${sleeve('M22-95L40-92L31-112', 30, -116)}
      <path d="M-30-158Q-38-146-30-143Q-22-146-30-158Z" fill="#6bbcf0"/>
    </g>
  </g></g>`;
}

function motherModel() {
  const top = '#c98a5b';
  const angryMark = line('M28-182Q34-176 29-169M47-182Q41-176 46-169M30-162Q37-167 45-162M29-188Q37-182 45-188', 4, '#e02020');
  return `<g transform="translate(140 208) scale(1.08)"><g class="mom-body">
    <g fill="#6b3f2a"><circle cy="-182" r="15"/><path d="M-39-114Q-45-181 0-181Q45-181 39-114Z"/></g>
    ${line('M-9-30V-8M9-30V-8', 11, SKIN)}
    <ellipse cx="-11" cy="-4" rx="11" ry="5" fill="#8a3b3b"/><ellipse cx="11" cy="-4" rx="11" ry="5" fill="#8a3b3b"/>
    <path d="M-21-104Q0-112 21-104L31-26Q0-18-31-26Z" fill="${top}"/>
    <path d="M-13-96H13L21-30Q0-24-21-30Z" fill="#fff6e6"/><path d="M-9-62H9V-48Q0-43-9-48Z" fill="#f3d9b5"/>
    <g class="m smile glare shadow">${line('M-22-95L-29-70L-8-66M22-95L29-70L8-66', 12, top)}<circle cx="-4" cy="-66" r="7" fill="${SKIN}"/><circle cx="4" cy="-66" r="7" fill="${SKIN}"/></g>
    <g class="m angry">${line('M-22-95L-42-76L-25-58M22-95L42-76L25-58', 12, top)}<circle cx="-23" cy="-57" r="7" fill="${SKIN}"/><circle cx="23" cy="-57" r="7" fill="${SKIN}"/></g>
    <circle class="mom-face" cy="-139" r="34" fill="${SKIN}"/>
    <path d="M-35-134Q-34-177 0-177Q34-177 35-134Q28-152 8-166Q-16-148-35-134Z" fill="#6b3f2a"/>
    <g class="m smile">
      <ellipse cx="-21" cy="-127" rx="6" ry="4" fill="#ffb3a6"/><ellipse cx="21" cy="-127" rx="6" ry="4" fill="#ffb3a6"/>
      <ellipse cx="-14" cy="-137" rx="4.5" ry="6" fill="${INK}"/><ellipse cx="14" cy="-137" rx="4.5" ry="6" fill="${INK}"/>
      <circle cx="-12.5" cy="-139.5" r="2" fill="#fff"/><circle cx="15.5" cy="-139.5" r="2" fill="#fff"/>
      ${line('M-21-149Q-14-154-8-150M21-149Q14-154 8-150', 2.5)}
      <path d="M-10-125H10Q8-113 0-113Q-8-113-10-125Z" fill="#b5403c"/>
    </g>
    <g class="m glare">
      ${line('M-22-147L-7-145M22-147L7-145', 3.5)}
      <path d="M-22-141H-6Q-7-131-14-131Q-21-131-22-141ZM6-141H22Q21-131 14-131Q7-131 6-141Z" fill="#fff" stroke="${INK}" stroke-width="1.5"/>
      <circle cx="-16" cy="-137" r="4" fill="${INK}"/><circle cx="12" cy="-137" r="4" fill="${INK}"/>
      <circle cx="-15" cy="-138.5" r="1.4" fill="#fff"/><circle cx="13" cy="-138.5" r="1.4" fill="#fff"/>
      ${line('M-23-141H-5M5-141H23', 3)}${line('M-7-118H7', 3, '#8a4a40')}
    </g>
    <g class="m shadow">
      ${line('M-10-118H10', 3)}
      <path d="M-35-130Q-35-177 0-177Q35-177 35-130Q0-118-35-130Z" fill="url(#gloomFace)"/>
      <g>${line('M-26-158V-136M-18-164V-134M-9-167V-132M0-168V-131M9-167V-132M18-164V-134M26-158V-136', 2, '#000')}</g>
      <ellipse cx="-14" cy="-137" rx="5" ry="2.5" fill="#fff"/><ellipse cx="14" cy="-137" rx="5" ry="2.5" fill="#fff"/>
    </g>
    <g class="m angry">
      ${line('M-24-152L-6-143M24-152L6-143', 5)}
      <path d="M-22-141L-7-136Q-12-130-19-133ZM22-141L7-136Q12-130 19-133Z" fill="${INK}"/>
      <path d="M-12-114Q0-131 12-114Z" fill="#a8322f"/>
      ${angryMark}
    </g>
  </g></g>`;
}

// config.js の値だけを使って組み立てる（プレイヤーの入力は入らない）
function drawFamily(svg, child) {
  svg.innerHTML = '<defs><linearGradient id="gloomFace" x1="0" y1="0" x2="0" y2="1"><stop offset=".35" stop-color="#0b0710"/><stop offset="1" stop-color="#0b0710" stop-opacity=".25"/></linearGradient></defs>'
    + motherModel() + kidModel(child);
}
