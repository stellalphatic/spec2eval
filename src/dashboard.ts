/** Fixed, data-free browser code. Result strings are rendered only as escaped HTML. */
export const dashboardScript = `(() => {
  const search = document.getElementById('task-filter');
  const verdict = document.getElementById('verdict-filter');
  const driver = document.getElementById('driver-filter');
  const order = document.getElementById('duration-order');
  const body = document.getElementById('attempts');
  const count = document.getElementById('visible-count');
  const rows = Array.from(body.children);
  const update = () => {
    const query = search.value.toLowerCase();
    let visible = 0;
    const sorted = rows.slice();
    if (order.value !== 'original') sorted.sort((a,b) => (Number(a.dataset.duration)-Number(b.dataset.duration)) * (order.value === 'ascending' ? 1 : -1));
    for (const row of sorted) {
      row.hidden = !row.dataset.task.toLowerCase().includes(query) || (verdict.value !== 'all' && row.dataset.verdict !== verdict.value) || (driver.value !== 'all' && row.dataset.driver !== driver.value);
      if (!row.hidden) visible++;
      body.appendChild(row);
    }
    count.textContent = visible + ' of ' + rows.length + ' attempts shown. Summary statistics above use all attempts.';
  };
  search.addEventListener('input', update);
  for (const control of [verdict, driver, order]) control.addEventListener('change', update);
  update();
})();`;
export const dashboardControls = `<section aria-label="Filter attempts"><label>Task <input type="search" id="task-filter" placeholder="Search task IDs"></label> <label>Verdict <select id="verdict-filter"><option value="all">All verdicts</option>${["PASS", "FAIL", "TIMEOUT", "ERROR", "CHEAT_DETECTED"].map((v) => `<option>${v}</option>`).join("")}</select></label> <label>Sandbox <select id="driver-filter"><option value="all">All drivers</option>${["local", "docker-runc", "docker-runsc", "unknown"].map((v) => `<option>${v}</option>`).join("")}</select></label> <label>Duration <select id="duration-order"><option value="original">Original order</option><option value="ascending">Fastest first</option><option value="descending">Slowest first</option></select></label><p id="visible-count" role="status" aria-live="polite"></p><noscript>All attempts are displayed. Enable JavaScript to filter and sort.</noscript></section>`;
