function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function fmtMoney(n, currency = 'NT$') {
  const num = Math.round(Number(n) || 0);
  return `${currency} ${num.toLocaleString('zh-TW')}`;
}

function fmtCompact(n) {
  const num = Number(n) || 0;
  if (Math.abs(num) >= 10000) {
    return `${(num / 10000).toFixed(num % 10000 === 0 ? 0 : 1)}萬`;
  }
  if (Math.abs(num) >= 1000) {
    return `${(num / 1000).toFixed(num % 1000 === 0 ? 0 : 1)}k`;
  }
  return String(Math.round(num));
}

/**
 * 分類圓餅圖 (SVG Donut)
 */
export function renderCategoryDonut(container, items, totalAmount, currency) {
  if (!container) return;
  if (!items || items.length === 0 || totalAmount <= 0) {
    container.innerHTML = `
      <div class="chart-empty">
        <span class="chart-empty-icon">🫖</span>
        <p>這個月還沒有支出紀錄，喝杯茶記一筆吧！</p>
      </div>
    `;
    return;
  }

  const size = 210;
  const cx = size / 2;
  const cy = size / 2;
  const r = 74;
  const strokeWidth = 28;
  const circumference = 2 * Math.PI * r;

  let offset = 0;
  const segments = items.map((item, idx) => {
    const ratio = item.amount / totalAmount;
    const dash = ratio * circumference;
    const gap = items.length > 1 ? Math.min(3.5, dash * 0.25) : 0;
    const visibleDash = Math.max(0.5, dash - gap);
    const seg = {
      ...item,
      idx,
      ratio,
      pct: Math.round(ratio * 1000) / 10,
      dasharray: `${visibleDash} ${circumference - visibleDash}`,
      dashoffset: -offset,
    };
    offset += dash;
    return seg;
  });

  const circles = segments
    .map(
      (s) => `
      <circle
        class="donut-seg"
        data-idx="${s.idx}"
        cx="${cx}"
        cy="${cy}"
        r="${r}"
        fill="none"
        stroke="${esc(s.color)}"
        stroke-width="${strokeWidth}"
        stroke-dasharray="${s.dasharray}"
        stroke-dashoffset="${s.dashoffset}"
        stroke-linecap="butt"
      />`
    )
    .join('');

  const legend = segments
    .map(
      (s) => `
      <button type="button" class="donut-legend-item" data-idx="${s.idx}">
        <span class="legend-dot" style="background:${esc(s.color)}"></span>
        <span class="legend-icon">${esc(s.icon)}</span>
        <span class="legend-name">${esc(s.category)}</span>
        <span class="legend-pct">${s.pct}%</span>
        <span class="legend-val">${esc(fmtMoney(s.amount, currency))}</span>
      </button>`
    )
    .join('');

  container.innerHTML = `
    <div class="donut-wrap">
      <div class="donut-svg-box">
        <svg viewBox="0 0 ${size} ${size}" class="donut-svg" role="img" aria-label="分類支出圓餅圖">
          <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="#F3ECE1" stroke-width="${strokeWidth}" />
          <g transform="rotate(-90 ${cx} ${cy})">
            ${circles}
          </g>
        </svg>
        <div class="donut-center">
          <div class="donut-center-label">本月總支出</div>
          <div class="donut-center-value">${esc(fmtMoney(totalAmount, currency))}</div>
          <div class="donut-center-sub">${segments.length} 個分類</div>
        </div>
      </div>
      <div class="donut-legend">${legend}</div>
    </div>
  `;

  const centerLabel = container.querySelector('.donut-center-label');
  const centerValue = container.querySelector('.donut-center-value');
  const centerSub = container.querySelector('.donut-center-sub');
  const segEls = container.querySelectorAll('.donut-seg');
  const legEls = container.querySelectorAll('.donut-legend-item');
  let activeIdx = null;

  const setActive = (idx) => {
    activeIdx = idx;
    segEls.forEach((el) => el.classList.toggle('is-active', Number(el.dataset.idx) === idx));
    legEls.forEach((el) => el.classList.toggle('is-active', Number(el.dataset.idx) === idx));
    if (idx === null) {
      centerLabel.textContent = '本月總支出';
      centerValue.textContent = fmtMoney(totalAmount, currency);
      centerSub.textContent = `${segments.length} 個分類`;
    } else {
      const s = segments[idx];
      centerLabel.textContent = `${s.icon} ${s.category}`;
      centerValue.textContent = fmtMoney(s.amount, currency);
      centerSub.textContent = `佔比 ${s.pct}%`;
    }
  };

  segEls.forEach((el) => {
    el.addEventListener('click', () => {
      const idx = Number(el.dataset.idx);
      setActive(activeIdx === idx ? null : idx);
    });
  });

  legEls.forEach((el) => {
    el.addEventListener('click', () => {
      const idx = Number(el.dataset.idx);
      setActive(activeIdx === idx ? null : idx);
    });
  });
}

/**
 * 每日花費長條圖 (SVG)
 */
export function renderDailyBars(container, daysData, dailyBudget, currency) {
  if (!container) return;
  const total = daysData.reduce((acc, d) => acc + d.amount, 0);
  if (total <= 0) {
    container.innerHTML = `
      <div class="chart-empty">
        <span class="chart-empty-icon">📅</span>
        <p>尚無每日支出資料可繪製。</p>
      </div>
    `;
    return;
  }

  const W = 560;
  const H = 190;
  const padL = 40;
  const padR = 12;
  const padT = 18;
  const padB = 28;
  const chartW = W - padL - padR;
  const chartH = H - padT - padB;

  const maxVal = Math.max(
    dailyBudget > 0 ? dailyBudget * 1.15 : 0,
    ...daysData.map((d) => d.amount),
    100
  );

  const count = daysData.length;
  const slotW = chartW / count;
  const barW = Math.max(5, Math.min(13, slotW * 0.62));

  const gridLines = [0.25, 0.5, 0.75, 1].map((r) => {
    const y = padT + chartH * (1 - r);
    const val = maxVal * r;
    return `
      <line x1="${padL}" y1="${y}" x2="${W - padR}" y2="${y}" stroke="#EDE4D6" stroke-dasharray="3 3" />
      <text x="${padL - 6}" y="${y + 3}" text-anchor="end" class="svg-axis-text">${esc(fmtCompact(val))}</text>
    `;
  }).join('');

  let budgetLine = '';
  if (dailyBudget > 0 && dailyBudget <= maxVal) {
    const by = padT + chartH * (1 - dailyBudget / maxVal);
    budgetLine = `
      <line x1="${padL}" y1="${by}" x2="${W - padR}" y2="${by}" stroke="#D97B66" stroke-width="1.5" stroke-dasharray="5 4" />
      <text x="${W - padR}" y="${by - 5}" text-anchor="end" class="svg-ref-text">日均預算 ${esc(fmtCompact(dailyBudget))}</text>
    `;
  }

  const bars = daysData
    .map((d, i) => {
      const x = padL + i * slotW + (slotW - barW) / 2;
      const h = d.amount > 0 ? Math.max(3, (d.amount / maxVal) * chartH) : 0;
      const y = padT + chartH - h;
      const isOver = dailyBudget > 0 && d.amount > dailyBudget;
      const fill = d.amount === 0 ? '#EDE4D6' : isOver ? '#D97B66' : '#85A78C';
      const showLabel = d.day === 1 || (d.day % 5 === 0 && count - d.day >= 2) || d.day === count;

      return `
        <g class="daily-bar-group" data-day="${d.day}" data-amount="${d.amount}">
          <rect x="${padL + i * slotW}" y="${padT}" width="${slotW}" height="${chartH}" fill="transparent" />
          ${h > 0 ? `<rect x="${x}" y="${y}" width="${barW}" height="${h}" rx="${barW / 2}" fill="${fill}" class="daily-bar-rect" />` : ''}
          ${showLabel ? `<text x="${padL + i * slotW + slotW / 2}" y="${H - 8}" text-anchor="middle" class="svg-axis-text">${d.day}</text>` : ''}
        </g>
      `;
    })
    .join('');

  container.innerHTML = `
    <div class="svg-chart-wrap">
      <div class="daily-tooltip" id="daily-tooltip">點選長條可查看當日金額</div>
      <svg viewBox="0 0 ${W} ${H}" class="line-svg" role="img" aria-label="每日支出圖表">
        ${gridLines}
        <line x1="${padL}" y1="${padT + chartH}" x2="${W - padR}" y2="${padT + chartH}" stroke="#D9CBB8" />
        ${bars}
        ${budgetLine}
      </svg>
    </div>
  `;

  const tip = container.querySelector('#daily-tooltip');
  container.querySelectorAll('.daily-bar-group').forEach((g) => {
    g.addEventListener('click', () => {
      const day = g.dataset.day;
      const amount = Number(g.dataset.amount) || 0;
      tip.textContent = `${day} 日支出：${fmtMoney(amount, currency)}`;
    });
  });
}

/**
 * 近 6 個月收支趨勢圖 (SVG)
 */
export function renderMonthlyTrend(container, monthsData, currency) {
  if (!container) return;
  const hasAny = monthsData.some((m) => m.income > 0 || m.expense > 0);
  if (!hasAny) {
    container.innerHTML = `
      <div class="chart-empty">
        <span class="chart-empty-icon">📈</span>
        <p>累積幾筆收支後，這裡會出現月趨勢比較圖。</p>
      </div>
    `;
    return;
  }

  const W = 560;
  const H = 210;
  const padL = 44;
  const padR = 14;
  const padT = 22;
  const padB = 34;
  const chartW = W - padL - padR;
  const chartH = H - padT - padB;

  const maxVal = Math.max(...monthsData.flatMap((m) => [m.income, m.expense]), 1000);
  const slotW = chartW / monthsData.length;
  const barW = Math.min(20, slotW * 0.26);
  const gap = 4;

  const gridLines = [0.25, 0.5, 0.75, 1].map((r) => {
    const y = padT + chartH * (1 - r);
    return `
      <line x1="${padL}" y1="${y}" x2="${W - padR}" y2="${y}" stroke="#EDE4D6" stroke-dasharray="3 3" />
      <text x="${padL - 6}" y="${y + 3}" text-anchor="end" class="svg-axis-text">${esc(fmtCompact(maxVal * r))}</text>
    `;
  }).join('');

  const groups = monthsData
    .map((m, i) => {
      const cx = padL + i * slotW + slotW / 2;
      const incH = m.income > 0 ? Math.max(3, (m.income / maxVal) * chartH) : 0;
      const expH = m.expense > 0 ? Math.max(3, (m.expense / maxVal) * chartH) : 0;
      const incX = cx - barW - gap / 2;
      const expX = cx + gap / 2;
      const incY = padT + chartH - incH;
      const expY = padT + chartH - expH;
      const shortMonth = `${Number(m.monthKey.slice(5, 7))}月`;

      return `
        <g class="trend-group" data-label="${esc(m.monthKey)}" data-inc="${m.income}" data-exp="${m.expense}">
          <rect x="${padL + i * slotW}" y="${padT}" width="${slotW}" height="${chartH}" fill="transparent" />
          ${incH > 0 ? `<rect x="${incX}" y="${incY}" width="${barW}" height="${incH}" rx="4" fill="#7EA185" />` : ''}
          ${expH > 0 ? `<rect x="${expX}" y="${expY}" width="${barW}" height="${expH}" rx="4" fill="#DF7E66" />` : ''}
          <text x="${cx}" y="${H - 12}" text-anchor="middle" class="svg-axis-text">${esc(shortMonth)}</text>
        </g>
      `;
    })
    .join('');

  container.innerHTML = `
    <div class="svg-chart-wrap">
      <div class="trend-header-row">
        <div class="trend-legend">
          <span><i class="dot-inc"></i>收入</span>
          <span><i class="dot-exp"></i>支出</span>
        </div>
        <div class="daily-tooltip" id="trend-tooltip">點選月份查看收支結餘</div>
      </div>
      <svg viewBox="0 0 ${W} ${H}" class="line-svg" role="img" aria-label="近六個月收支趨勢">
        ${gridLines}
        <line x1="${padL}" y1="${padT + chartH}" x2="${W - padR}" y2="${padT + chartH}" stroke="#D9CBB8" />
        ${groups}
      </svg>
    </div>
  `;

  const tip = container.querySelector('#trend-tooltip');
  container.querySelectorAll('.trend-group').forEach((g) => {
    g.addEventListener('click', () => {
      const label = g.dataset.label;
      const inc = Number(g.dataset.inc) || 0;
      const exp = Number(g.dataset.exp) || 0;
      const net = inc - exp;
      tip.textContent = `${label}｜收 ${fmtMoney(inc, currency)}・支 ${fmtMoney(exp, currency)}・餘 ${fmtMoney(net, currency)}`;
    });
  });
}
