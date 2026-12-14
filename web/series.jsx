import React, {useEffect, useMemo, useState} from 'react';
import {
  ArrowLeft, Bookmark, Check, Clapperboard, Film, ImagePlus, Play, Plus, Sparkles, Trash2, X
} from 'lucide-react';
import {api, CATEGORIES, cx, fmtDuration, post, thumbGradient, timeAgo, uploadImage, wideThumb} from './lib.js';
import {Avatar, EmptyState, RoleBadge} from './components.jsx';

const coverOf = item => item?.artUrl || item?.thumb || '';
const artStyle = item => !coverOf(item) ? {backgroundImage: thumbGradient(item?.title || 'ARINX')} : undefined;
const canManage = (item, user) => !!user && (!!item?.userId && item.userId === user.id || ['owner', 'admin'].includes(user.role || user.panel));

function SeriesCard({item, onOpen}) {
  return (
    <button className="nx-card" onClick={() => onOpen(item)}>
      <span className="nx-card-art" style={artStyle(item)}>
        {coverOf(item) && <img src={coverOf(item)} alt="" loading="lazy" />}
        <span className="nx-card-count"><Film size={12} />{item.episodeCount || 0} ep</span>
        <span className="nx-card-play"><Play size={18} fill="currentColor" /></span>
      </span>
      <span className="nx-card-body">
        <b>{item.title}</b>
        <small>{item.category} · {item.author} <RoleBadge role={item.authorRole} /></small>
      </span>
    </button>
  );
}

function SeriesRow({title, eyebrow, items, onOpen}) {
  if (!items.length) return null;
  return (
    <section className="nx-row">
      <div className="nx-row-head"><h2>{title}</h2>{eyebrow && <span>{eyebrow}</span>}</div>
      <div className="nx-cards">{items.map(item => <SeriesCard key={item.id} item={item} onOpen={onOpen} />)}</div>
    </section>
  );
}

export function SeriesHome({series, videos, myList, onToggleList, onOpen, onNavigate, user, onCreate, onlyList = false}) {
  const list = onlyList ? series.filter(item => myList.includes(item.id)) : series;
  const featured = list.find(item => item.id === myList[0]) || list[0];
  const openSeries = item => onNavigate({page: 'seriesDetail', id: item.id});
  const play = () => {
    if (!featured) return;
    const video = videos.find(v => v.id === featured.firstEpisodeId);
    if (video) onOpen(video); else openSeries(featured);
  };
  const recent = useMemo(() => [...list].sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)), [list]);
  const grouped = CATEGORIES.filter(c => c !== 'All').map(category => ({category, items: list.filter(item => item.category === category)})).filter(row => row.items.length);

  if (!list.length) {
    return (
      <div className="nx-home">
        <div className="nx-empty glass">
          <span className="empty-icon"><Clapperboard size={30} /></span>
          <span className="eyebrow">ARINX Series</span>
          <h1>{onlyList ? 'Your list is empty.' : 'A blank screen, ready for a story.'}</h1>
          <p>{onlyList ? 'Add series from the home row to build your own watchlist.' : 'Series are playlists of your videos. Group uploads, imports and AI scenes into episodes and give them a cinematic home.'}</p>
          <div className="yt-empty-actions">
            <button className="btn btn-primary btn-lg" onClick={() => (user ? onCreate() : onNavigate({openAuth: true}))}><Plus size={18} />Create your first series</button>
            {!onlyList && <button className="btn btn-glass btn-lg" onClick={() => onNavigate({page: 'home'})}>Explore Streams</button>}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="nx-home">
      <section className="nx-hero" style={artStyle(featured)}>
        {coverOf(featured) && <img className="nx-hero-art" src={featured.artUrl || wideThumb({thumb: featured.thumb})} alt="" />}
        <span className="nx-hero-veil" />
        <div className="nx-hero-copy">
          <span className="hero-tag"><Sparkles size={13} />Featured series</span>
          <h1>{featured.title}</h1>
          <div className="nx-hero-meta"><span>{featured.category}</span><span>{featured.episodeCount} episode{featured.episodeCount === 1 ? '' : 's'}</span><span>{featured.author} <RoleBadge role={featured.authorRole} /></span></div>
          <p>{featured.description || 'A cinematic playlist made on ARINX.'}</p>
          <div className="nx-hero-actions">
            <button className="btn btn-primary btn-lg" onClick={play}><Play size={18} fill="currentColor" />Play episode one</button>
            <button className="btn btn-glass btn-lg" onClick={() => openSeries(featured)}><Film size={17} />See episodes</button>
            <button className={cx('btn btn-glass btn-lg', myList.includes(featured.id) && 'is-saved')} onClick={() => onToggleList(featured.id)}>
              {myList.includes(featured.id) ? <Check size={17} /> : <Bookmark size={17} />}{myList.includes(featured.id) ? 'In my list' : 'My list'}
            </button>
          </div>
        </div>
      </section>

      <div className="nx-toolbar">
        <div><span className="eyebrow">Series, not scrolling</span><h2>{onlyList ? 'My list' : 'Pick a story.'}</h2></div>
        <div className="nx-toolbar-actions">
          <button className="btn btn-glass" onClick={() => onNavigate({page: onlyList ? 'series' : 'mylist'})}><Bookmark size={16} />{onlyList ? 'All series' : 'My list'}</button>
          <button className="btn btn-primary" onClick={() => (user ? onCreate() : onNavigate({openAuth: true}))}><Plus size={16} />New series</button>
        </div>
      </div>

      <SeriesRow title="Trending series" eyebrow="What creators are building" items={list} onOpen={openSeries} />
      <SeriesRow title="New releases" eyebrow="Freshly added" items={recent} onOpen={openSeries} />
      {grouped.map(row => <SeriesRow key={row.category} title={row.category} eyebrow={`${row.items.length} series`} items={row.items} onOpen={openSeries} />)}
    </div>
  );
}

export function SeriesDetail({id, videos, user, myList, onToggleList, onOpen, onNavigate, notify, onChange}) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [videoId, setVideoId] = useState('');
  const [episodeTitle, setEpisodeTitle] = useState('');
  const [busy, setBusy] = useState(false);

  const load = () => {
    setError('');
    api(`series/${id}`).then(setData).catch(err => setError(err.message || 'Series not found.'));
  };
  useEffect(() => { setData(null); load(); }, [id]);

  if (error) return <div className="nx-home"><EmptyState icon={Film} title="Series unavailable" text={error} /></div>;
  if (!data) return <div className="nx-home"><div className="nx-loading">Loading series…</div></div>;

  const {series, episodes} = data;
  const manage = canManage(series, user);
  const art = series.artUrl ? {thumb: series.artUrl} : (episodes.find(e => e.thumb) || series);
  const first = episodes[0];

  const addEpisode = async event => {
    event.preventDefault();
    if (!videoId) return;
    setBusy(true);
    try {
      await post(`series/${id}/episodes`, {videoId, title: episodeTitle.trim()});
      setVideoId(''); setEpisodeTitle('');
      notify?.('Episode added');
      load(); onChange?.();
    } catch (err) { notify?.(err.message || 'Could not add that episode', 'error'); }
    finally { setBusy(false); }
  };
  const removeEpisode = async video => {
    if (!window.confirm(`Remove "${video.episodeTitle}" from this series?`)) return;
    try {
      await api(`series/${id}/episodes/${video.id}`, {method: 'DELETE'});
      notify?.('Episode removed'); load(); onChange?.();
    } catch (err) { notify?.(err.message || 'Could not remove the episode', 'error'); }
  };
  const changeCover = async event => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (!/^image\/(jpeg|png|webp|gif)$/.test(file.type) || file.size > 6 * 1048576) { notify?.('Choose an image under 6 MB', 'error'); return; }
    setBusy(true);
    try {
      const uploaded = await uploadImage(file);
      await post(`series/${id}/cover`, {imageUrl: uploaded.url});
      notify?.('Series cover updated'); load(); onChange?.();
    } catch (err) { notify?.(err.message || 'Could not update the cover', 'error'); }
    finally { setBusy(false); }
  };
  const deleteSeries = async () => {
    if (!window.confirm(`Delete the series "${series.title}"? Videos stay in Streams.`)) return;
    try {
      await api(`series/${id}`, {method: 'DELETE'});
      notify?.('Series deleted'); onChange?.(); onNavigate({page: 'series'});
    } catch (err) { notify?.(err.message || 'Could not delete the series', 'error'); }
  };

  return (
    <div className="nx-detail">
      <section className="nx-backdrop" style={artStyle(art)}>
        {art?.thumb && <img src={wideThumb({thumb: art.thumb})} alt="" />}
        <span className="nx-hero-veil" />
        <button className="nx-back" onClick={() => onNavigate({page: 'series'})}><ArrowLeft size={17} />All series</button>
        <div className="nx-detail-copy">
          <span className="hero-tag"><Clapperboard size={13} />Series · {series.category}</span>
          <h1>{series.title}</h1>
          <div className="nx-hero-meta"><span>{episodes.length} episode{episodes.length === 1 ? '' : 's'}</span><span>Curated by {series.author} <RoleBadge role={series.authorRole} /></span><span>{timeAgo(series.updatedAt)}</span></div>
          <p>{series.description || 'A playlist of videos from across ARINX.'}</p>
          <div className="nx-hero-actions">
            {first && <button className="btn btn-primary btn-lg" onClick={() => onOpen(first)}><Play size={18} fill="currentColor" />Play episode 1</button>}
            <button className={cx('btn btn-glass btn-lg', myList.includes(series.id) && 'is-saved')} onClick={() => onToggleList(series.id)}>{myList.includes(series.id) ? <Check size={17} /> : <Bookmark size={17} />}{myList.includes(series.id) ? 'In my list' : 'Add to my list'}</button>
          </div>
        </div>
      </section>

      <section className="nx-episodes">
        <div className="nx-row-head"><h2>Episodes</h2><span>{episodes.length} in this series</span></div>
        {episodes.length ? episodes.map((episode, index) => (
          <article key={episode.id} className="nx-episode">
            <span className="nx-ep-no">{String(index + 1).padStart(2, '0')}</span>
            <button className="nx-ep-art" style={artStyle(episode)} onClick={() => onOpen(episode)} aria-label={`Play ${episode.episodeTitle}`}>
              {episode.thumb ? <img src={episode.thumb} alt="" loading="lazy" /> : <Play size={18} fill="currentColor" />}
            </button>
            <div className="nx-ep-copy">
              <b>{episode.episodeTitle}</b>
              <small>{episode.author} {episode.durationSec ? `· ${fmtDuration(episode.durationSec)}` : ''} {episode.category}</small>
              {episode.description && <p>{episode.description}</p>}
            </div>
            <div className="nx-ep-actions">
              <button className="btn btn-glass" onClick={() => onOpen(episode)}><Play size={14} fill="currentColor" />Play</button>
              {manage && <button className="icon-btn ghost danger" title="Remove episode" aria-label="Remove episode" onClick={() => removeEpisode(episode)}><Trash2 size={16} /></button>}
            </div>
          </article>
        )) : <EmptyState icon={Film} title="No episodes yet" text="Add a video from Streams to start this series." />}
      </section>

      {manage && (
        <section className="nx-manage glass">
          <div className="nx-row-head"><h2>Manage series</h2><span>Only you and admins can change this</span></div>
          <form className="nx-add" onSubmit={addEpisode}>
            <div className="field-control">
              <select value={videoId} onChange={event => setVideoId(event.target.value)} aria-label="Choose a video">
                <option value="">Choose a video from Streams…</option>
                {videos.map(video => <option key={video.id} value={video.id}>{video.title}</option>)}
              </select>
            </div>
            <div className="field-control"><input value={episodeTitle} onChange={event => setEpisodeTitle(event.target.value)} placeholder="Episode title (optional)" aria-label="Episode title" /></div>
            <button className="btn btn-primary" type="submit" disabled={busy || !videoId}><Plus size={16} />{busy ? 'Adding…' : 'Add episode'}</button>
          </form>
          <div className="cover-change">
            <label className="btn btn-glass"><ImagePlus size={15} />Change cover<input type="file" accept="image/jpeg,image/png,image/webp,image/gif" onChange={changeCover} hidden /></label>
            {series.artUrl ? <button className="text-btn" onClick={async () => { await post(`series/${id}/cover`, {imageUrl: ''}); notify?.('Cover removed'); load(); }}>Remove cover</button> : <span className="destination-hint">Add a thumbnail so this series looks like a title in the row.</span>}
          </div>
          <button className="btn btn-glass danger" onClick={deleteSeries}><Trash2 size={15} />Delete series</button>
        </section>
      )}
    </div>
  );
}

export function SeriesModal({open, onClose, onCreated, notify}) {
  const [form, setForm] = useState({title: '', description: '', category: 'Entertainment', artUrl: ''});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [coverPreview, setCoverPreview] = useState('');
  if (!open) return null;
  const update = key => event => setForm(current => ({...current, [key]: event.target.value}));
  const chooseCover = async event => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (!/^image\/(jpeg|png|webp|gif)$/.test(file.type) || file.size > 6 * 1048576) { setError('Choose a JPG, PNG, WEBP or GIF under 6 MB.'); return; }
    setBusy(true); setError('');
    try {
      const uploaded = await uploadImage(file);
      setCoverPreview(URL.createObjectURL(file));
      setForm(current => ({...current, artUrl: uploaded.url}));
    } catch (err) { setError(err.message || 'Could not upload that cover.'); }
    finally { setBusy(false); }
  };
  const submit = async event => {
    event.preventDefault();
    setBusy(true); setError('');
    try {
      const created = await post('series', form);
      notify?.('Series created — add your episodes');
      onCreated?.(created);
      setForm({title: '', description: '', category: 'Entertainment', artUrl: ''});
      setCoverPreview('');
      onClose?.();
    } catch (err) { setError(err.message || 'Could not create the series.'); }
    finally { setBusy(false); }
  };
  return (
    <div className="modal-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) onClose?.(); }}>
      <div className="modal-card glass" role="dialog" aria-modal="true" aria-label="Create a series">
        <div className="modal-head"><div><span className="eyebrow">ARINX Series</span><h2>New series</h2><p>Turn a set of videos into one cinematic story.</p></div><button className="icon-btn ghost" onClick={onClose} aria-label="Close">×</button></div>
        <form onSubmit={submit}>
          <label className="field"><span>Title</span><div className="field-control"><input value={form.title} onChange={update('title')} maxLength={120} placeholder="e.g. Blue Planet" required /></div></label>
          <label className="field"><span>Description</span><div className="field-control"><textarea value={form.description} onChange={update('description')} maxLength={2000} placeholder="What is this series about?" /></div></label>
          <div className="field-grid">
            <label className="field"><span>Category</span><div className="field-control"><select value={form.category} onChange={update('category')}>{CATEGORIES.filter(c => c !== 'All').map(c => <option key={c}>{c}</option>)}</select></div></label>
            <div className="field">
              <span>Cover art <em>optional</em></span>
              <div className="cover-picker">
                <label className="btn btn-glass cover-btn"><ImagePlus size={15} />Upload{form.artUrl ? ' new' : ''}<input type="file" accept="image/jpeg,image/png,image/webp,image/gif" onChange={chooseCover} hidden /></label>
                {coverPreview && <button type="button" className="cover-thumb" title="Remove cover" onClick={() => { setCoverPreview(''); setForm(current => ({...current, artUrl: ''})); }}><img src={coverPreview} alt="Cover preview" /><X size={13} /></button>}
                <input value={form.artUrl} onChange={update('artUrl')} placeholder="or paste an image URL" />
              </div>
            </div>
          </div>
          {error && <div className="form-error">{error}</div>}
          <div className="modal-actions"><button type="button" className="btn btn-glass" onClick={onClose}>Cancel</button><button type="submit" className="btn btn-primary" disabled={busy || !form.title.trim()}><Sparkles size={16} />{busy ? 'Creating…' : 'Create series'}</button></div>
        </form>
      </div>
    </div>
  );
}
