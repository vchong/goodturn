const config = window.GOODTURN_CONFIG;
const statusEl = document.querySelector('#connectionStatus');
const boardEl = document.querySelector('#board');
const formEl = document.querySelector('#postForm');
const statsEl = document.querySelector('#stats');
const searchInput = document.querySelector('#searchInput');
const filterButtons = document.querySelectorAll('[data-filter]');
const authorInput = formEl.elements.author_name;
const formStatusEl = document.querySelector('#formStatus');

const POST_COOLDOWN_MS = 30_000;
const POST_WINDOW_MS = 10 * 60 * 1000;
const POSTS_PER_WINDOW = 5;
const POST_TIMES_KEY = 'goodturn-post-times';

authorInput.value = localStorage.getItem('goodturn-author') || '';

const supabaseClient = window.supabase.createClient(config.supabaseUrl, config.supabaseKey);
let posts = [];
let activeFilter = 'all';
let searchTerm = '';

function recentPostTimes() {
  let times = [];
  try {
    times = JSON.parse(localStorage.getItem(POST_TIMES_KEY) || '[]');
  } catch {
    times = [];
  }

  const cutoff = Date.now() - POST_WINDOW_MS;
  const recent = times
    .filter((time) => Number.isFinite(time) && time > cutoff)
    .sort((a, b) => a - b);
  localStorage.setItem(POST_TIMES_KEY, JSON.stringify(recent));
  return recent;
}

function postingLimitMessage() {
  const times = recentPostTimes();
  const now = Date.now();
  const newest = times.at(-1);

  if (newest && now - newest < POST_COOLDOWN_MS) {
    const seconds = Math.ceil((POST_COOLDOWN_MS - (now - newest)) / 1000);
    return `Please wait ${seconds}s before posting again.`;
  }

  if (times.length >= POSTS_PER_WINDOW) {
    const minutes = Math.ceil((POST_WINDOW_MS - (now - times[0])) / 60000);
    return `Demo posting limit reached. Try again in about ${minutes}m.`;
  }

  return null;
}

function recordPostTime() {
  const times = recentPostTimes();
  times.push(Date.now());
  localStorage.setItem(POST_TIMES_KEY, JSON.stringify(times));
}

function setConnectionState(state, label) {
  statusEl.className = `status-pill ${state}`;
  statusEl.textContent = label;
}

function escapeHtml(value = '') {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}

function formatTime(dateValue) {
  if (!dateValue) return 'just now';
  const seconds = Math.max(0, Math.floor((Date.now() - new Date(dateValue).getTime()) / 1000));
  if (seconds < 60) return 'just now';
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' }).format(new Date(dateValue));
}

function postCard(post) {
  const type = post.type === 'offer' ? 'offer' : 'need';
  const claimed = post.status === 'claimed';
  return `
    <article class="post-card ${type} ${claimed ? 'claimed' : ''}">
      <div class="post-meta">
        <span class="type-badge">${type === 'offer' ? 'Offering help' : 'Needs help'}</span>
        <time>${formatTime(post.created_at)}</time>
      </div>
      <h2>${escapeHtml(post.title)}</h2>
      <p>${escapeHtml(post.description || 'No extra details yet.')}</p>
      <div class="post-footer">
        <span class="author">${escapeHtml(post.author_name || 'Anonymous neighbor')}</span>
        ${claimed ? '<span class="state">Claimed</span>' : `<button class="claim-button" data-claim-id="${post.id}">I'll help</button>`}
      </div>
    </article>`;
}

function sortPosts() {
  posts.sort((a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0));
}

function upsertPost(post) {
  const index = posts.findIndex((item) => item.id === post.id);
  if (index === -1) posts.push(post);
  else posts[index] = post;
  sortPosts();
}

function visiblePosts() {
  return posts.filter((post) => {
    const matchesFilter =
      activeFilter === 'all' ||
      post.type === activeFilter ||
      post.status === activeFilter;
    const haystack = `${post.title || ''} ${post.description || ''} ${post.author_name || ''}`.toLowerCase();
    return matchesFilter && haystack.includes(searchTerm);
  });
}

function renderStats() {
  const openNeeds = posts.filter((post) => post.type === 'need' && post.status !== 'claimed').length;
  const openOffers = posts.filter((post) => post.type === 'offer' && post.status !== 'claimed').length;
  const claimed = posts.filter((post) => post.status === 'claimed').length;
  statsEl.innerHTML = `<strong>${openNeeds}</strong> open needs · <strong>${openOffers}</strong> open offers · <strong>${claimed}</strong> connections made`;
}

function renderPosts() {
  renderStats();
  const filtered = visiblePosts();

  if (!filtered.length) {
    const emptyCopy = posts.length
      ? ['Nothing matches', 'Try another search or filter.']
      : ['No posts yet', 'The first request or offer will appear here.'];
    boardEl.innerHTML = `
      <div class="empty-card">
        <h2>${emptyCopy[0]}</h2>
        <p>${emptyCopy[1]}</p>
      </div>`;
    return;
  }

  boardEl.innerHTML = filtered.map(postCard).join('');
}

async function loadPosts() {
  const { data, error } = await supabaseClient
    .from('posts')
    .select('*')
    .order('created_at', { ascending: false });

  if (error) throw error;
  posts = data || [];
  sortPosts();
  renderPosts();
}

function subscribeToPosts() {
  supabaseClient
    .channel('goodturn-posts')
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'posts' },
      (payload) => {
        if (payload.eventType === 'DELETE') {
          posts = posts.filter((post) => post.id !== payload.old.id);
        } else {
          upsertPost(payload.new);
        }
        renderPosts();
      },
    )
    .subscribe((status) => {
      if (status === 'SUBSCRIBED') setConnectionState('online', 'Live updates connected');
      if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') setConnectionState('offline', 'Realtime connection issue');
    });
}

async function createPost(event) {
  event.preventDefault();
  formStatusEl.textContent = '';

  const limitMessage = postingLimitMessage();
  if (limitMessage) {
    formStatusEl.textContent = limitMessage;
    return;
  }

  const formData = new FormData(formEl);
  const post = {
    title: formData.get('title').trim(),
    author_name: formData.get('author_name').trim(),
    type: formData.get('type'),
    description: formData.get('description').trim(),
    status: 'open',
    created_at: new Date().toISOString(),
  };

  const submitButton = formEl.querySelector('button');
  submitButton.disabled = true;
  submitButton.textContent = 'Posting…';

  try {
    const { error } = await supabaseClient.from('posts').insert(post);
    if (error) throw error;
    localStorage.setItem('goodturn-author', post.author_name);
    recordPostTime();
    formEl.reset();
    formStatusEl.textContent = 'Posted. It should appear on the board immediately.';
    authorInput.value = post.author_name;
    await loadPosts();
  } catch (error) {
    console.error(error);
    formStatusEl.textContent = 'Could not create the post. Check the public insert policy in Supabase.';
  } finally {
    submitButton.disabled = false;
    submitButton.textContent = 'Post to the board';
  }
}

async function claimPost(id) {
  try {
    const { error } = await supabaseClient.from('posts').update({ status: 'claimed' }).eq('id', id);
    if (error) throw error;
    await loadPosts();
  } catch (error) {
    console.error(error);
    alert('Could not claim this post. Check the public update policy in Supabase.');
  }
}

async function initializeBoard() {
  try {
    await loadPosts();
    setConnectionState('online', 'Connected to Supabase');
    subscribeToPosts();
  } catch (error) {
    console.error(error);
    setConnectionState('offline', 'Connection issue');
    boardEl.innerHTML = `
      <div class="empty-card">
        <h2>Could not load the board</h2>
        <p>Check the Supabase URL, key, RLS policies and network connection.</p>
      </div>`;
  }
}

formEl.addEventListener('submit', createPost);
boardEl.addEventListener('click', (event) => {
  const button = event.target.closest('[data-claim-id]');
  if (button) claimPost(button.dataset.claimId);
});
searchInput.addEventListener('input', (event) => {
  searchTerm = event.target.value.trim().toLowerCase();
  renderPosts();
});
filterButtons.forEach((button) => {
  button.addEventListener('click', () => {
    activeFilter = button.dataset.filter;
    filterButtons.forEach((item) => item.classList.toggle('active', item === button));
    renderPosts();
  });
});

initializeBoard();
