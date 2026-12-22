// Search, plus left/right arrow keys to move between poems. The site works without this file.
{
  const $ = id => document.getElementById(id);
  const box = $('search'), q = $('q'), hits = $('hits'), none = $('none');
  let index = window.INDEX;

  const draw = () => {
    const s = q.value.trim().toLowerCase();
    const found = s && index ? index.filter(p => (p.t + '\n' + p.x).toLowerCase().includes(s)) : [];
    hits.replaceChildren(...found.map(p => {
      const li = document.createElement('li'), a = document.createElement('a'), b = document.createElement('b'), i = document.createElement('i');
      const lines = p.x.split('\n');
      a.href = p.u; b.textContent = p.t;
      i.textContent = lines.find(l => l.toLowerCase().includes(s)) || lines[0];
      a.append(b, i); li.append(a); return li;
    }));
    none.hidden = !(s && index && !found.length);
  };
  $('find').addEventListener('click', async () => {
    box.showModal(); q.focus();
    if (!index) { index = await (await fetch('/search.json')).json(); draw(); }
  });
  q.addEventListener('input', draw);
  q.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); hits.querySelector('a')?.click(); } });
  box.addEventListener('click', e => { if (e.target === box || e.target.closest('a')) box.close(); });

  addEventListener('keydown', e => {
    if (box.open || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
    const key = { ArrowLeft: 'prev', ArrowRight: 'next' }[e.key];
    const to = key && document.querySelector('[data-prev],[data-next]')?.dataset[key];
    if (to) location.href = to;
  });
}
