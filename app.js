const config = window.GOODTURN_CONFIG;
const statusEl = document.querySelector('#connectionStatus');
const boardEl = document.querySelector('#board');

const supabase = window.supabase.createClient(config.supabaseUrl, config.supabaseKey);
let posts = [];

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
        <span class="state">${claimed ? 'Claimed' : 'Open'}</span>
      </div>
    </article>`;
}

function renderPosts() {
  if (!posts.length) {
    boardEl.innerHTML = `
      <div class="empty-card">
        <h2>No posts yet</h2>
        <p>The first request or offer will appear here.</p>
      </div>`;
    return;
  }

  boardEl.innerHTML = posts.map(postCard).join('');
}

async function loadPosts() {
  const { data, error } = await supabase
    .from('posts')
    .select('*')
    .order('created_at', { ascending: false });

  if (error) throw error;
  posts = data || [];
  renderPosts();
}

async function initializeBoard() {
  try {
    await loadPosts();
    setConnectionState('online', 'Connected to Supabase');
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

initializeBoard();
