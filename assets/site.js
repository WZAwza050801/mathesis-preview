const params = new URLSearchParams(location.search);
const views = { problems: '开放问题', fields: '数学专题', sources: '论文与来源', news: '数学新闻' };
const view = Object.hasOwn(views, params.get('view')) ? params.get('view') : 'problems';
const id = params.get('id');
const byId = (name) => document.getElementById(name);

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function link(text, url, className) {
  const anchor = element('a', text, className);
  anchor.href = url;
  return anchor;
}

function browse(section, values = {}) {
  const query = new URLSearchParams();
  if (section !== 'problems') query.set('view', section);
  for (const [key, value] of Object.entries(values)) {
    if (value) query.set(key, value);
  }
  return `./browse.html${query.size ? `?${query}` : ''}`;
}

function webUrl(value) {
  try {
    const url = new URL(value);
    return ['https:', 'http:'].includes(url.protocol) ? url.href : '';
  } catch {
    return '';
  }
}

function record(title, url, meta, summary) {
  const row = element('li', '', 'record');
  const heading = element('h2');
  const titleLink = link(title, url);
  heading.append(titleLink);
  row.append(element('p', meta, 'record-meta'), heading);
  if (summary) row.append(element('p', summary));
  return row;
}

function labelProblem(item) {
  return [item.uid, item.demo ? '演示题' : '公开题卡', item.msc_primary && `MSC ${item.msc_primary}`, item.pub_year].filter(Boolean).join(' · ');
}

function labelNews(item) {
  return [item.date, item.demo ? '演示新闻' : '已发布'].join(' · ');
}

function renderStatement(text) {
  const statement = element('div', '', 'statement');
  let offset = 0;
  const matches = text.matchAll(/(?<!\\)\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\]|\\\(([\s\S]+?)\\\)|(?<!\\)\$([^$\n]+?)\$/g);
  for (const match of matches) {
    statement.append(text.slice(offset, match.index));
    const display = match[1] !== undefined || match[2] !== undefined;
    const formula = element(display ? 'div' : 'span', match[0], display ? 'formula' : 'inline-formula');
    window.katex?.render(match.slice(1).find((part) => part !== undefined), formula, {
      displayMode: display, throwOnError: false, trust: false,
    });
    statement.append(formula);
    offset = match.index + match[0].length;
  }
  statement.append(text.slice(offset));
  return statement;
}

function displayList(rows, emptyText, className = 'record-list') {
  if (!rows.length) {
    byId('results').replaceChildren(element('p', emptyText, 'empty'));
    return;
  }
  const list = element('ul', '', className);
  list.append(...rows);
  byId('results').replaceChildren(list);
}

function pageHeading(title, description, back) {
  byId('page-title').textContent = title;
  byId('page-description').textContent = description;
  if (back) {
    byId('return-link').href = browse(back);
    byId('return-link').textContent = `← ${views[back]}`;
  }
  document.title = `${title} · Mathesis`;
}

function setFeatured(data) {
  const problem = data.problems.find((item) => !item.demo) ?? data.problems[0];
  if (problem) {
    const url = browse('problems', { id: problem.uid });
    byId('featured-meta').textContent = labelProblem(problem);
    byId('featured-title').textContent = problem.title || `开放问题 ${problem.uid}`;
    byId('featured-title').href = url;
    byId('featured-summary').textContent = problem.statement;
    byId('featured-link').href = url;
    document.querySelector('.hero .primary').href = url;
  }
  byId('latest-news').replaceChildren(...data.news.slice(0, 3).map((item) =>
    record(item.title, browse('news', { id: item.id }), labelNews(item), item.summary)));
}

function mscCodes(item) {
  return [item.msc_primary, ...item.msc_secondary].filter(Boolean);
}

function addOptions(select, values) {
  const choices = [...new Set(values.filter(Boolean).map(String))].sort((a, b) => a.localeCompare(b, 'zh-CN', { numeric: true }));
  for (const value of choices) {
    const option = element('option', value);
    option.value = value;
    select.add(option);
  }
}

function showProblems(data) {
  const form = byId('filters');
  const controls = form.elements;
  const problems = data.problems;
  addOptions(controls.msc, problems.flatMap(mscCodes));
  addOptions(controls.year, problems.map((item) => item.pub_year));
  addOptions(controls.journal, problems.map((item) => item.journal));
  for (const field of ['q', 'msc', 'year', 'journal']) controls[field].value = params.get(field) || '';
  form.hidden = false;
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    location.href = browse('problems', Object.fromEntries(new FormData(form)));
  });

  const terms = controls.q.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const matches = problems.filter((item) => {
    const sourceTitle = data.sources.find((source) => source.id === item.source_id)?.title;
    const content = [item.uid, item.title, item.statement, item.journal, sourceTitle].filter(Boolean).join(' ').toLowerCase();
    return terms.every((term) => content.includes(term)) &&
      (!controls.msc.value || mscCodes(item).includes(controls.msc.value)) &&
      (!controls.year.value || String(item.pub_year) === controls.year.value) &&
      (!controls.journal.value || item.journal === controls.journal.value);
  });
  const perPage = 24;
  const totalPages = Math.max(1, Math.ceil(matches.length / perPage));
  const page = Math.min(totalPages, Math.max(1, Number.parseInt(params.get('page'), 10) || 1));
  const offset = (page - 1) * perPage;
  byId('result-count').textContent = `找到 ${matches.length} 道题${totalPages > 1 ? `，第 ${page} / ${totalPages} 页` : ''}`;
  displayList(matches.slice(offset, offset + perPage).map((item) => record(
    item.title || `开放问题 ${item.uid}`, browse('problems', { id: item.uid }), labelProblem(item), item.statement,
  )), '没有找到符合条件的题。试试删减关键词或清除筛选。');
  const pagination = byId('pagination');
  const filters = Object.fromEntries(new FormData(form));
  if (page > 1) pagination.append(link('← 上一页', browse('problems', { ...filters, page: page - 1 })));
  if (page < totalPages) pagination.append(link('下一页 →', browse('problems', { ...filters, page: page + 1 })));
  pagination.hidden = !pagination.childElementCount;
}

function showFields(data) {
  const counts = new Map();
  for (const problem of data.problems) {
    for (const code of new Set(mscCodes(problem))) counts.set(code, (counts.get(code) || 0) + 1);
  }
  const rows = [...counts].sort(([a], [b]) => a.localeCompare(b)).map(([code, count]) =>
    record(`MSC ${code}`, browse('problems', { msc: code }), `${count} 道题`));
  displayList(rows, '本期数据暂无已分类的专题。');
}

function sourceLink(data, sourceId) {
  const source = data.sources.find((entry) => entry.id === sourceId);
  return source ? link(source.title, browse('sources', { id: source.id })) : null;
}

function detailSection(title) {
  const section = element('section', '', 'reading-panel');
  section.append(element('h2', title));
  return section;
}

function detailsList(entries) {
  const list = element('dl', '', 'detail-facts');
  for (const [label, value] of entries) {
    if (!value) continue;
    list.append(element('dt', label), element('dd', String(value)));
  }
  return list;
}

function problemLink(problem) {
  return link(problem.title || problem.uid, browse('problems', { id: problem.uid }));
}

function showProblem(data, problem) {
  pageHeading(problem.title || `开放问题 ${problem.uid}`, labelProblem(problem), 'problems');
  const statement = detailSection('陈述');
  statement.append(renderStatement(problem.statement));
  if (problem.formula) {
    const formula = element('div', problem.formula, 'formula');
    statement.append(formula);
    window.katex?.render(problem.formula, formula, { displayMode: true, throwOnError: false, trust: false });
  }

  const discussion = detailSection('关联讨论');
  const discussionUrl = webUrl(problem.discussion_url);
  discussion.append(element('p', '可直接浏览公开讨论。发帖和回复需登录 GitHub。', 'record-meta'));
  const actions = element('div', '', 'actions');
  actions.append(link(discussionUrl ? '打开这道题的讨论 ↗' : '发起讨论 ↗', discussionUrl || `${data.discussions}/new`, 'button primary'));
  if (!discussionUrl) {
    discussion.append(element('p', `在 GitHub 发帖时，请在标题中注明题号 ${problem.uid}，并附上本页链接。`));
    const button = element('button', '复制题号和链接', 'copy-button');
    const feedback = element('span', '', 'record-meta');
    feedback.setAttribute('role', 'status');
    button.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(`【${problem.uid}】${problem.title || '开放问题'}\n${location.href}`);
        feedback.textContent = '已复制';
      } catch {
        feedback.textContent = `可手动复制题号 ${problem.uid} 和浏览器地址。`;
      }
    });
    actions.append(button, feedback);
  }
  discussion.append(actions);

  const body = element('div', '', 'detail-stack');
  body.append(statement, discussion);

  const origin = sourceLink(data, problem.source_id);
  const external = webUrl(problem.source_url);
  const sidebar = element('aside', '', 'detail-stack');
  if (origin || external) {
    const sources = detailSection('来源');
    if (origin) sources.append(origin);
    if (external) sources.append(link('查看原始文献 ↗', external));
    sidebar.append(sources);
  }
  const facts = detailSection('编目信息');
  facts.append(detailsList([
    ['题号', problem.uid],
    ['MSC', mscCodes(problem).join('、')],
    ['刊载', problem.journal],
    ['年份', problem.pub_year],
    ['状态', problem.status_display || '状态待核对。'],
  ]));
  sidebar.append(facts);

  const layout = element('div', '', 'detail-grid');
  layout.append(body, sidebar);
  return layout;
}

function showSource(data, item) {
  const kind = item.demo ? '演示来源' : '公开出处';
  pageHeading(item.title, kind, 'sources');
  const origin = detailSection('来源详情');
  if (item.description) origin.append(element('p', item.description));
  origin.append(detailsList([['来源编号', item.id], ['类型', kind]]));
  const external = webUrl(item.url);
  if (external) origin.append(link('查看原始文献 ↗', external));

  const layout = element('div', '', 'detail-stack source-detail');
  layout.append(origin);
  const related = data.problems.filter((problem) => problem.source_id === item.id);
  if (related.length) {
    const problems = detailSection('关联题卡');
    const list = element('ul', '', 'detail-links');
    const discussions = element('ul', '', 'detail-links');
    for (const problem of related) {
      const row = element('li');
      row.append(problemLink(problem));
      list.append(row);
      const url = webUrl(problem.discussion_url);
      if (url) {
        const thread = element('li');
        thread.append(link(`${problem.uid} 的讨论 ↗`, url));
        discussions.append(thread);
      }
    }
    problems.append(list);
    layout.append(problems);
    if (discussions.childElementCount) {
      const section = detailSection('关联讨论');
      section.append(discussions);
      layout.append(section);
    }
  }
  return layout;
}

function showNewsDetail(data, item) {
  pageHeading(item.title, labelNews(item), 'news');
  const article = element('article', '', 'reading-panel news-article');
  article.append(element('p', item.summary, 'news-lead'));
  if (item.body) article.append(element('p', item.body, 'news-body'));

  const nav = element('nav', '', 'news-links');
  nav.setAttribute('aria-label', '来源和关联内容');
  const source = sourceLink(data, item.source_id);
  const external = webUrl(item.source_url);
  const problem = data.problems.find((entry) => entry.uid === item.problem_id);
  if (source) nav.append(source);
  if (external) nav.append(link('打开原始来源 ↗', external));
  if (problem) {
    nav.append(problemLink(problem));
    const discussion = webUrl(problem.discussion_url);
    if (discussion) nav.append(link('查看关联讨论 ↗', discussion));
  }
  if (nav.childElementCount) article.append(nav);
  return article;
}

function showNews(data) {
  const rows = data.news.map((item) => {
    const row = record(item.title, browse('news', { id: item.id }), item.demo ? '演示新闻' : '', item.summary);
    const heading = element('div', '', 'news-row-title');
    heading.append(...row.children);
    const source = sourceLink(data, item.source_id);
    const external = webUrl(item.source_url);
    const problem = data.problems.find((entry) => entry.uid === item.problem_id);
    const origin = element('div', '', 'news-row-meta');
    const topic = element('div', '', 'news-row-meta');
    if (source || external) origin.append(element('span', '来源', 'news-mobile-label'), source || link('原始来源 ↗', external));
    if (problem) topic.append(element('span', '关联题卡', 'news-mobile-label'), problemLink(problem));
    const date = element('time', item.date, 'news-date');
    date.dateTime = item.date;
    row.append(heading, origin, date, topic);
    return row;
  });

  displayList(rows, '本期暂无新闻。', 'record-list news-list');
  if (rows.length) {
    const labels = element('div', '', 'news-list-heading');
    labels.setAttribute('aria-hidden', 'true');
    for (const label of ['标题', '来源', '日期', '关联题卡']) labels.append(element('span', label));
    byId('results').prepend(labels);
  }
}

function showBrowse(data) {
  document.body.dataset.section = view;
  document.querySelector(`[data-view="${view}"]`).setAttribute('aria-current', 'page');
  const descriptions = {
    problems: '按题号、陈述或论文出处查找问题。',
    fields: '按数学主题浏览公开题卡。',
    sources: '从论文和参考资料回到相关题卡。',
    news: '阅读数学新闻、原始出处与关联开放问题。',
  };
  pageHeading(views[view], descriptions[view]);
  if (id && view !== 'fields') {
    const item = data[view].find((entry) => (view === 'problems' ? entry.uid : entry.id) === id);
    if (item) {
      document.body.dataset.detail = view;
      const content = view === 'problems' ? showProblem(data, item)
        : view === 'sources' ? showSource(data, item)
        : showNewsDetail(data, item);
      byId('results').replaceChildren(content);
    } else {
      pageHeading('找不到这条记录', '请回到目录重新选择。', view);
      byId('results').replaceChildren(link(`返回${views[view]}`, browse(view)));
    }
    return;
  }
  if (view === 'problems') showProblems(data);
  if (view === 'fields') showFields(data);
  if (view === 'sources') displayList(data.sources.map((item) => record(
    item.title, browse('sources', { id: item.id }), item.demo ? '演示来源' : '公开出处', item.description,
  )), '本期暂无来源。');
  if (view === 'news') showNews(data);
}

async function start() {
  try {
    const response = await fetch('./data/catalog.json');
    if (!response.ok) throw new Error(`catalog HTTP ${response.status}`);
    const data = await response.json();
    if (document.body.dataset.page === 'home') setFeatured(data);
    else showBrowse(data);
  } catch (error) {
    console.error(error);
    const results = byId('results');
    if (results) results.replaceChildren(element('p', '暂时无法读取目录，请刷新重试。', 'empty'));
  }
}

start();
