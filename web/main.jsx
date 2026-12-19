import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {createRoot} from 'react-dom/client';
import {
  Bell, Bookmark, Clapperboard, Command, Compass, LayoutDashboard, LogOut, MessageCircle, Moon, Plus,
  Search, Shield, Sparkles, Sun, UploadCloud, UserRound
} from 'lucide-react';
import catalog from './catalog.json';
import {api, cx, mergeVideos, post, read, timeAgo, write} from './lib.js';
import {Avatar, Logo, RoleBadge, Toasts} from './components.jsx';
import {AuthModal, CommandPalette, UploadModal} from './overlays.jsx';
import {Library, SearchPage, Shorts} from './pages.jsx';
import {YouTubeHome} from './ytHome.jsx';
import {PostsFeed} from './posts.jsx';
import {SeriesDetail, SeriesHome, SeriesModal} from './series.jsx';
import {ArinxAI} from './ai.jsx';
import {Watch} from './watch.jsx';
import './style.css';

const readRoute = () => {
  const params = new URLSearchParams(location.search);
  const id = params.get('v');
  if (id) return {page: 'watch', id};
  const page = params.get('page');
  const mode = params.has('mode') ? (params.get('mode') === 'series' ? 'series' : 'streams') : null;
  if (['shorts', 'library', 'search', 'ai', 'posts', 'series', 'seriesDetail', 'mylist'].includes(page)) return {page, mode, q: params.get('q') || '', tab: params.get('tab') || '', id: params.get('id') || ''};
  return {page: 'home', mode};
};
const toQuery = route => {
  if (!route) return '';
  const params = new URLSearchParams();
  if (route.page === 'watch' && route.id) params.set('v', route.id);
  else if (route.page && route.page !== 'home') params.set('page', route.page);
  if (route.page === 'seriesDetail' && route.id) params.set('id', route.id);
  if (route.mode === 'series') params.set('mode', 'series');
  if (route.q) params.set('q', route.q);
  if (route.tab) params.set('tab', route.tab);
  return params.toString();
};

function App() {
  const [route, setRoute] = useState(readRoute);
  const [mode, setMode] = useState(() => readRoute().mode || read('arinx.mode', 'streams'));
  const [seriesList, setSeriesList] = useState([]);
  const [postsList, setPostsList] = useState([]);
  const [notifications, setNotifications] = useState([]);
  const [notifOpen, setNotifOpen] = useState(false);
  const [seriesOpen, setSeriesOpen] = useState(false);
  const [myList, setMyList] = useState(() => read('arinx.myList', []));
  const [user, setUser] = useState(undefined);
  const [managed, setManaged] = useState([]);
  const [health, setHealth] = useState(null);
  const [theme, setTheme] = useState(() => read('arinx.theme', 'dark'));
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [authOpen, setAuthOpen] = useState(false);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [searchDraft, setSearchDraft] = useState(() => readRoute().q || '');
  const [toasts, setToasts] = useState([]);
  const [progress, setProgress] = useState(() => read('arinx.progress', {}));
  const [saved, setSaved] = useState(() => read('arinx.saved', []));
  const [historyList, setHistoryList] = useState(() => read('arinx.history', []));
  const [likedList, setLikedList] = useState(() => read('arinx.liked', []));
  const [cinema, setCinema] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const searchRef = useRef(null);
  const menuRef = useRef(null);
  const notifRef = useRef(null);

  const videos = useMemo(() => mergeVideos(managed, catalog), [managed]);
  const maxMB = health?.uploadLimitMB || 16;
  const r2 = !!health?.r2;
  const storage = r2 ? 'R2 video · D1 text' : 'R2 not enabled · D1 fallback';

  const toastSeqRef = useRef(0);
  const notify = useCallback((message, kind = 'ok') => {
    const id = ++toastSeqRef.current;
    setToasts(current => [...current.slice(-3), {id, message, kind}]);
    setTimeout(() => setToasts(current => current.filter(toast => toast.id !== id)), 4200);
  }, []);

  const loadVideos = useCallback(async () => {
    try { const data = await api('videos'); setManaged(data.videos || []); } catch { /* keep catalog */ }
    return [];
  }, []);
  const loadSeries = useCallback(async () => {
    try { const data = await api('series'); setSeriesList(data.series || []); } catch { /* keep empty */ }
  }, []);
  const loadPosts = useCallback(async () => {
    try { const data = await api('posts'); setPostsList(data.posts || []); } catch { /* keep empty */ }
  }, []);
  const loadNotifications = useCallback(async () => {
    try { const data = await api('notifications'); setNotifications(data.notifications || []); } catch { /* keep empty */ }
  }, []);

  useEffect(() => {
    let alive = true;
    api('auth').then(data => alive && setUser(data.user)).catch(() => alive && setUser(null));
    api('health').then(data => alive && setHealth(data)).catch(() => {});
    api('videos').then(data => alive && setManaged(data.videos || [])).catch(() => {});
    api('series').then(data => alive && setSeriesList(data.series || [])).catch(() => {});
    api('posts').then(data => alive && setPostsList(data.posts || [])).catch(() => {});
    api('notifications').then(data => alive && setNotifications(data.notifications || [])).catch(() => {});
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    if (!user) return;
    const timer = setInterval(loadNotifications, 30000);
    return () => clearInterval(timer);
  }, [user, loadNotifications]);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    write('arinx.theme', theme);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', theme === 'dark' ? '#040914' : '#eef4ff');
  }, [theme]);

  useEffect(() => {
    if (route.page === 'search') setSearchDraft(route.q || '');
  }, [route.page, route.q]);

  useEffect(() => {
    const onPop = () => { const next = readRoute(); setRoute(next); setMode(next.mode || read('arinx.mode', 'streams')); };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  useEffect(() => {
    if (route.page !== 'watch' || !route.id) return;
    setHistoryList(current => {
      const next = [{id: route.id, at: Date.now()}, ...current.filter(item => item.id !== route.id)].slice(0, 80);
      write('arinx.history', next);
      return next;
    });
  }, [route.page, route.id]);

  useEffect(() => {
    const onKey = event => {
      const typing = ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName) || document.activeElement?.isContentEditable;
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault(); setPaletteOpen(value => !value);
      } else if (event.key === '/' && !typing) {
        event.preventDefault(); searchRef.current?.focus();
      } else if (event.key === 'Escape') {
        setCinema(false); setMenuOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    if (!menuOpen) return;
    const onClick = event => { if (!menuRef.current?.contains(event.target)) setMenuOpen(false); };
    document.addEventListener('pointerdown', onClick);
    return () => document.removeEventListener('pointerdown', onClick);
  }, [menuOpen]);

  useEffect(() => {
    if (!notifOpen) return;
    const onClick = event => { if (!notifRef.current?.contains(event.target)) setNotifOpen(false); };
    document.addEventListener('pointerdown', onClick);
    return () => document.removeEventListener('pointerdown', onClick);
  }, [notifOpen]);

  const go = useCallback(next => {
    if (next?.openAuth) { setAuthOpen(true); return; }
    const picked = !next ? {page: 'home'} : typeof next === 'string' ? {page: next} : next.id && !next.page ? {page: 'watch', id: next.id} : next;
    const target = {...picked, mode: picked.mode || mode};
    setMenuOpen(false);
    setCinema(false);
    const qs = toQuery(target);
    const apply = () => {
      window.history.pushState({}, '', qs ? `/?${qs}` : location.pathname);
      setRoute(target);
      window.scrollTo({top: 0, behavior: 'instant'});
    };
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (document.startViewTransition && !reduce) document.startViewTransition(apply);
    else apply();
  }, [mode]);

  const switchMode = nextMode => {
    if (nextMode === mode) return;
    setMode(nextMode);
    write('arinx.mode', nextMode);
    go({page: nextMode === 'series' ? 'series' : 'home', mode: nextMode});
  };

  const toggleMyList = useCallback(id => {
    setMyList(current => {
      const next = current.includes(id) ? current.filter(item => item !== id) : [id, ...current];
      write('arinx.myList', next);
      return next;
    });
  }, []);

  const unread = notifications.filter(item => !item.read).length;
  const readNotification = async id => {
    try { await post(`notifications/${id}/read`); loadNotifications(); } catch { /* ignore */ }
  };
  const readAllNotifications = async () => {
    try { await post('notifications/read-all'); setNotifOpen(false); loadNotifications(); } catch { /* ignore */ }
  };

  const openVideo = useCallback(video => {
    go({page: 'watch', id: video.id});
  }, [go]);

  const saveProgress = useCallback((id, t, d) => {
    setProgress(current => {
      const next = {...current, [id]: {t, d, at: Date.now()}};
      write('arinx.progress', next);
      return next;
    });
  }, []);

  const toggleSave = useCallback(video => {
    const has = saved.includes(video.id);
    const next = has ? saved.filter(id => id !== video.id) : [video.id, ...saved];
    setSaved(next); write('arinx.saved', next);
    notify(has ? 'Removed from Watch later' : 'Saved to Watch later', 'save');
  }, [saved, notify]);

  const toggleLikeLocal = useCallback((id, isLiked) => {
    setLikedList(current => {
      const next = isLiked ? [id, ...current.filter(item => item !== id)] : current.filter(item => item !== id);
      write('arinx.liked', next);
      return next;
    });
  }, []);

  const logout = async () => {
    try { await post('auth', {action: 'logout'}); } catch { /* already out */ }
    setUser(null); setMenuOpen(false); notify('Signed out of ARINX');
  };

  const uploaded = async (id, meta = {}) => {
    try { const data = await api('videos'); setManaged(data.videos || []); } catch { /* noop */ }
    loadSeries();
    if (meta.seriesId) go({page: 'seriesDetail', id: meta.seriesId});
    else go({page: 'watch', id});
  };

  const submitSearch = event => {
    event.preventDefault();
    go({page: 'search', q: searchDraft.trim()});
  };

  const isOwner = user && (user.role === 'owner' || user.panel === 'owner');
  const isAdmin = user && ['admin', 'owner'].includes(user.role || user.panel);
  const panelLabel = isOwner ? 'Owner panel' : 'Admin tools';
  const panelHint = isOwner ? 'Full owner control' : 'Temporary moderation only';
  const actions = useMemo(() => {
    const list = [
      {id: 'ai', label: 'Arinx AI — turn code into video', hint: 'Keyless · anyone can create', icon: Sparkles, run: () => go({page: 'ai'})},
      {id: 'publish', label: 'Publish a video', hint: 'Upload a file or link a source', icon: UploadCloud, run: () => (user ? setUploadOpen(true) : setAuthOpen(true))},
      {id: 'theme', label: `Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`, hint: 'Appearance', icon: theme === 'dark' ? Sun : Moon, run: () => setTheme(value => (value === 'dark' ? 'light' : 'dark'))},
      {id: 'library', label: 'Open your library', hint: 'History, saved and likes', icon: Bookmark, run: () => go({page: 'library'})}
    ];
    if (user) list.push({id: 'signout', label: `Sign out of ${user.name}`, hint: 'Account', icon: LogOut, run: logout});
    else list.push({id: 'signin', label: 'Sign in or create an account', hint: 'Account', icon: UserRound, run: () => setAuthOpen(true)});
    if (isAdmin) list.push({id: 'admin', label: isOwner ? 'Open owner panel' : 'Open admin tools', hint: panelHint, icon: LayoutDashboard, run: () => { location.href = '/admin'; }});
    return list;
  }, [user, theme, isAdmin, isOwner, go]);

  const watchVideo = route.page === 'watch' ? videos.find(video => video.id === route.id) : null;
  const navItems = mode === 'series' ? [
    {page: 'series', label: 'Series', icon: Clapperboard},
    {page: 'mylist', label: 'My list', icon: Bookmark},
    {page: 'posts', label: 'Posts', icon: MessageCircle},
    {page: 'search', label: 'Search', icon: Search},
    {page: 'library', label: 'Library', icon: Bookmark}
  ] : [
    {page: 'home', label: 'Discover', icon: Compass},
    {page: 'ai', label: 'Arinx AI', icon: Sparkles},
    {page: 'shorts', label: 'Shorts', icon: Clapperboard},
    {page: 'posts', label: 'Posts', icon: MessageCircle},
    {page: 'search', label: 'Search', icon: Search},
    {page: 'library', label: 'Library', icon: Bookmark}
  ];

  return (
    <div className="app">
      <div className="ambient" aria-hidden="true"><span className="orb orb-a" /><span className="orb orb-b" /><span className="orb orb-c" /><span className="grid-lines" /></div>
      <aside className="rail">
        <button className="rail-logo" onClick={() => go({page: mode === 'series' ? 'series' : 'home'})} aria-label="ARINX home"><Logo word={false} /></button>
        <nav className="rail-nav" aria-label="Primary">
          {navItems.map(({page, label, icon: Icon}) => (
            <button key={page} className={cx('rail-btn', route.page === page && 'active')} onClick={() => go({page})} aria-current={route.page === page ? 'page' : undefined}>
              <Icon size={20} /><span>{label}</span>
            </button>
          ))}
          <button className="rail-btn" onClick={() => (user ? setUploadOpen(true) : setAuthOpen(true))}><Plus size={20} /><span>Publish</span></button>
          {isAdmin && <a className={cx('rail-btn', isOwner && 'owner-link')} href="/admin"><Shield size={20} /><span>{isOwner ? 'Owner panel' : 'Admin tools'}</span></a>}
        </nav>
        <div className="rail-bottom">
          <button className="rail-btn" onClick={() => setPaletteOpen(true)}><Command size={20} /><span>Jump</span></button>
          <button className="rail-btn" onClick={() => setTheme(value => (value === 'dark' ? 'light' : 'dark'))}>{theme === 'dark' ? <Sun size={20} /> : <Moon size={20} />}<span>Theme</span></button>
          {user ? (
            <button className="rail-avatar" onClick={() => setMenuOpen(value => !value)} aria-label="Account menu"><Avatar name={user.name} size={38} role={user.role} email={user.email} /><span className="presence" /></button>
          ) : (
            <button className="rail-btn" onClick={() => setAuthOpen(true)}><UserRound size={20} /><span>Sign in</span></button>
          )}
        </div>
      </aside>

      <div className="shell">
        <header className="topbar">
          <button className="topbar-brand" onClick={() => go({page: mode === 'series' ? 'series' : 'home'})} aria-label="ARINX home"><Logo /></button>
          <div className="mode-switch" role="tablist" aria-label="Choose experience">
            <button role="tab" aria-selected={mode === 'streams'} className={cx(mode === 'streams' && 'active')} onClick={() => switchMode('streams')}><Compass size={15} />Streams</button>
            <button role="tab" aria-selected={mode === 'series'} className={cx(mode === 'series' && 'active')} onClick={() => switchMode('series')}><Clapperboard size={15} />Series</button>
          </div>
          <form className="global-search" onSubmit={submitSearch} role="search">
            <Search size={18} />
            <input ref={searchRef} value={searchDraft} onChange={event => setSearchDraft(event.target.value)} placeholder="Search films, creators, frequencies…" aria-label="Search ARINX" />
            <button type="button" className="key-btn" onClick={() => setPaletteOpen(true)} aria-label="Open command palette"><Command size={13} />K</button>
          </form>
          <div className="topbar-actions">
            {user && (
              <div className="notif-wrap" ref={notifRef}>
                <button className="icon-btn ghost notif-btn" onClick={() => setNotifOpen(value => !value)} aria-label={`Notifications${unread ? `, ${unread} unread` : ''}`} title="Notifications"><Bell size={18} />{unread > 0 && <span className="notif-count">{unread}</span>}</button>
                {notifOpen && (
                  <div className="notif-pop glass">
                    <div className="notif-head"><b>Notifications</b>{unread > 0 && <button onClick={readAllNotifications}>Mark all read</button>}</div>
                    {notifications.length ? notifications.map(item => (
                      <button key={item.id} className={cx('notif-item', !item.read && 'unread')} onClick={() => readNotification(item.id)}>
                        <span className={cx('notif-dot', item.type)} />
                        <span><b>{item.title}</b><small>{item.body}</small><em>{timeAgo(item.createdAt) || 'Just now'}</em></span>
                      </button>
                    )) : <div className="notif-empty">No messages yet.</div>}
                  </div>
                )}
              </div>
            )}
            <button className="icon-btn ghost ai-btn" onClick={() => go({page: 'ai'})} aria-label="Arinx AI" title="Arinx AI"><Sparkles size={18} /></button>
            <button className="icon-btn ghost" onClick={() => setPaletteOpen(true)} aria-label="Command palette"><Command size={18} /></button>
            <button className="btn btn-primary publish-btn" onClick={() => (user ? setUploadOpen(true) : setAuthOpen(true))}><UploadCloud size={16} /><span>Publish</span></button>
            {user ? (
              <div className="user-menu" ref={menuRef}>
                <button className="avatar-btn" onClick={() => setMenuOpen(value => !value)} aria-label="Account menu"><Avatar name={user.name} size={36} role={user.role} email={user.email} /></button>
                {menuOpen && (
                  <div className="user-pop glass">
                    <div className="user-pop-head"><Avatar name={user.name} size={40} role={user.role} email={user.email} /><div><b>{user.name} <RoleBadge role={user.role} /></b><small>{user.role} account</small></div></div>
                    {isAdmin && <a className="user-pop-item" href="/admin"><LayoutDashboard size={16} />{panelLabel}</a>}
                    <button className="user-pop-item" onClick={() => { setMenuOpen(false); setUploadOpen(true); }}><UploadCloud size={16} />Publish a video</button>
                    <button className="user-pop-item" onClick={() => { setMenuOpen(false); go({page: 'library'}); }}><Bookmark size={16} />Your library</button>
                    <button className="user-pop-item danger" onClick={logout}><LogOut size={16} />Sign out</button>
                  </div>
                )}
              </div>
            ) : (
              <button className="btn btn-glass signin-btn" onClick={() => setAuthOpen(true)}><UserRound size={16} /><span>Sign in</span></button>
            )}
          </div>
        </header>

        <main className="stage">
          {route.page === 'home' && mode === 'streams' && <YouTubeHome videos={videos} posts={postsList} progress={progress} saved={saved} onOpen={openVideo} onNavigate={go} onUpload={() => (user ? setUploadOpen(true) : setAuthOpen(true))} onNeedAuth={() => setAuthOpen(true)} onPostsChanged={loadPosts} notify={notify} user={user} maxMB={maxMB} />}
          {(route.page === 'series' || route.page === 'mylist' || (route.page === 'home' && mode === 'series')) && (
            <SeriesHome series={seriesList} videos={videos} myList={myList} onToggleList={toggleMyList} onOpen={openVideo} onNavigate={go} user={user} onCreate={() => setSeriesOpen(true)} onlyList={route.page === 'mylist'} />
          )}
          {route.page === 'seriesDetail' && <SeriesDetail id={route.id} videos={videos} user={user} myList={myList} onToggleList={toggleMyList} onOpen={openVideo} onNavigate={go} notify={notify} onChange={loadSeries} />}
          {route.page === 'posts' && <PostsFeed posts={postsList} user={user} onChanged={loadPosts} onNeedAuth={() => setAuthOpen(true)} notify={notify} onNavigate={go} />}
          {route.page === 'ai' && <ArinxAI onOpen={openVideo} onCreated={loadVideos} notify={notify} user={user} />}
          {route.page === 'watch' && <Watch video={watchVideo} videos={videos} user={user} liked={likedList.includes(route.id)} saved={saved.includes(route.id)} progress={progress} onProgress={saveProgress} onToggleSave={toggleSave} onToggleLike={toggleLikeLocal} onNavigate={go} onAuth={() => setAuthOpen(true)} notify={notify} cinema={cinema} setCinema={setCinema} />}
          {route.page === 'shorts' && <Shorts videos={videos} saved={saved} onOpen={openVideo} onToggleSave={toggleSave} onLike={video => { if (!user) setAuthOpen(true); else notify('Open the video to leave a like'); }} />}
          {route.page === 'library' && <Library videos={videos} user={user} progress={progress} saved={saved} history={historyList} liked={likedList} onOpen={openVideo} onUpload={() => (user ? setUploadOpen(true) : setAuthOpen(true))} onNeedAuth={() => setAuthOpen(true)} initialTab={route.tab} onNavigate={go} />}
          {route.page === 'search' && <SearchPage videos={videos} query={route.q || ''} onQuery={q => go({page: 'search', q})} onOpen={openVideo} onNavigate={go} onUpload={() => (user ? setUploadOpen(true) : setAuthOpen(true))} maxMB={maxMB} />}
        </main>

        <footer className="site-foot">
          <div className="foot-brand"><Logo /><span>Your world, in motion.</span></div>
          <div className="foot-meta">
            <span className={cx('foot-dot', !r2 && 'warn')} />{storage} · {maxMB} MB uploads · edge delivery
          </div>
          <div className="foot-links">
            <a href="/admin">Admin</a>
            <a href="/api/health" target="_blank" rel="noreferrer">Status</a>
            <span>© {new Date().getFullYear()} ARINX</span>
          </div>
        </footer>
      </div>

      <nav className="bottom-nav glass" aria-label="Mobile">
        {mode === 'series' ? (
          <>
            <button className={cx(route.page === 'series' && 'active')} onClick={() => go({page: 'series'})}><Clapperboard size={20} /><span>Series</span></button>
            <button className={cx(route.page === 'mylist' && 'active')} onClick={() => go({page: 'mylist'})}><Bookmark size={20} /><span>My list</span></button>
            <button className={cx(route.page === 'posts' && 'active')} onClick={() => go({page: 'posts'})}><MessageCircle size={20} /><span>Posts</span></button>
            <button className={cx(route.page === 'library' && 'active')} onClick={() => go({page: 'library'})}><Bookmark size={20} /><span>Library</span></button>
            <button className={cx(mode === 'series' && 'active')} onClick={() => switchMode('streams')}><Compass size={20} /><span>Streams</span></button>
          </>
        ) : (
          <>
            <button className={cx(route.page === 'home' && 'active')} onClick={() => go({page: 'home'})}><Compass size={20} /><span>Discover</span></button>
            <button className={cx(route.page === 'shorts' && 'active')} onClick={() => go({page: 'shorts'})}><Clapperboard size={20} /><span>Shorts</span></button>
            <button className={cx(route.page === 'ai' && 'active')} onClick={() => go({page: 'ai'})} aria-label="Arinx AI"><Sparkles size={20} /><span>AI</span></button>
            <button className={cx(route.page === 'posts' && 'active')} onClick={() => go({page: 'posts'})}><MessageCircle size={20} /><span>Posts</span></button>
            <button className={cx(route.page === 'search' && 'active')} onClick={() => go({page: 'search'})}><Search size={20} /><span>Search</span></button>
          </>
        )}
      </nav>

      <AuthModal open={authOpen} onClose={() => setAuthOpen(false)} onDone={setUser} notify={notify} />
      <UploadModal open={uploadOpen} onClose={() => setUploadOpen(false)} user={user} maxMB={maxMB} r2={r2} series={seriesList} onUploaded={uploaded} onNeedAuth={() => { setUploadOpen(false); setAuthOpen(true); }} notify={notify} />
      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} videos={videos} actions={actions} onNavigate={go} onOpenVideo={openVideo} />
      <SeriesModal open={seriesOpen} onClose={() => setSeriesOpen(false)} onCreated={created => { loadSeries(); go({page: 'seriesDetail', id: created.id}); }} notify={notify} />
      <Toasts items={toasts} onDismiss={id => setToasts(current => current.filter(toast => toast.id !== id))} />
    </div>
  );
}

createRoot(document.getElementById('root')).render(<App />);
