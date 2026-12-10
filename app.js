const config = window.GOODTURN_CONFIG;
const statusEl = document.querySelector('#connectionStatus');
const boardEl = document.querySelector('#board');

const supabase = window.supabase.createClient(config.supabaseUrl, config.supabaseKey);

function setConnectionState(state, label) {
  statusEl.className = `status-pill ${state}`;
  statusEl.textContent = label;
}

async function checkConnection() {
  try {
    const { error } = await supabase.from('posts').select('id', { head: true, count: 'exact' });
    if (error) throw error;
    setConnectionState('online', 'Connected to Supabase');
  } catch (error) {
    console.error(error);
    setConnectionState('offline', 'Connection issue');
    boardEl.innerHTML = `
      <div class="empty-card">
        <h2>Could not connect</h2>
        <p>Check the Supabase URL, key, RLS policies and network connection.</p>
      </div>`;
  }
}

checkConnection();
