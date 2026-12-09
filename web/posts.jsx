import React, {useState} from 'react';
import {Link2, MessageCircle, Send, Sparkles, Trash2} from 'lucide-react';
import {api, cx, post, timeAgo} from './lib.js';
import {Avatar, EmptyState, RoleBadge} from './components.jsx';

function canDelete(postItem, user) {
  if (!user) return false;
  if (postItem.userId && postItem.userId === user.id) return true;
  return ['owner', 'admin'].includes(user.role || user.panel);
}

export function PostCard({post: item, user, onDelete, onNavigate}) {
  const linkHost = (() => { try { return new URL(item.linkUrl).hostname.replace(/^www\./, ''); } catch { return ''; } })();
  return (
    <article className="post-card glass">
      <div className="post-head">
        <Avatar name={item.author} size={38} role={item.authorRole} email={item.authorEmail} />
        <div className="post-who">
          <b>{item.author} <RoleBadge role={item.authorRole} /></b>
          <small>{timeAgo(item.createdAt) || 'Just now'}</small>
        </div>
        {canDelete(item, user) && (
          <button className="icon-btn ghost post-del" title="Delete post" aria-label="Delete post" onClick={() => onDelete?.(item)}><Trash2 size={16} /></button>
        )}
      </div>
      <p className="post-body">{item.body}</p>
      {item.imageUrl && <a className="post-image" href={item.linkUrl || item.imageUrl} target="_blank" rel="noreferrer"><img src={item.imageUrl} alt="" /></a>}
      {item.linkUrl && !item.imageUrl && (
        <a className="post-link" href={item.linkUrl} target="_blank" rel="noreferrer"><Link2 size={15} /><span>{linkHost || item.linkUrl}</span></a>
      )}
      <div className="post-foot">
        <span><MessageCircle size={14} />Community post</span>
        <button onClick={() => onNavigate?.({page: 'posts'})}>View all posts</button>
      </div>
    </article>
  );
}

export function PostsFeed({posts, user, onChanged, onNeedAuth, notify, onNavigate, compact = false}) {
  const [text, setText] = useState('');
  const [link, setLink] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');

  const submit = async event => {
    event.preventDefault();
    if (!user) { onNeedAuth?.(); return; }
    if (!text.trim()) return;
    setSending(true); setError('');
    try {
      await post('posts', {body: text.trim(), linkUrl: link.trim()});
      setText(''); setLink('');
      notify?.('Post shared with the community');
      onChanged?.();
    } catch (err) { setError(err.message || 'Could not share that post.'); }
    finally { setSending(false); }
  };

  const remove = async item => {
    if (!window.confirm('Delete this post permanently?')) return;
    try {
      await api(`posts/${item.id}`, {method: 'DELETE'});
      notify?.('Post deleted');
      onChanged?.();
    } catch (err) { notify?.(err.message || 'Could not delete the post', 'error'); }
  };

  const list = compact ? posts.slice(0, 4) : posts;

  return (
    <div className={cx('posts-page', compact && 'posts-compact')}>
      {!compact && (
        <div className="posts-intro">
          <span className="eyebrow"><MessageCircle size={13} />Streams community</span>
          <h1>Posts</h1>
          <p>Share updates, links and ideas with everyone on ARINX.</p>
        </div>
      )}
      {user ? (
        <form className="post-composer glass" onSubmit={submit}>
          <Avatar name={user.name} size={40} role={user.role} email={user.email} />
          <div className="composer-main">
            <textarea value={text} onChange={event => setText(event.target.value)} maxLength={2000} placeholder="What's happening in your world?" aria-label="Write a post" />
            <div className="composer-row">
              <input value={link} onChange={event => setLink(event.target.value)} placeholder="Optional link (https://…)" aria-label="Optional link" />
              <button className="btn btn-primary" type="submit" disabled={sending || !text.trim()}>{sending ? 'Sharing…' : 'Share'}<Send size={15} /></button>
            </div>
            {error && <div className="form-error">{error}</div>}
          </div>
        </form>
      ) : (
        !compact && <button className="glass post-signin" onClick={onNeedAuth}><Sparkles size={17} />Sign in to share a post</button>
      )}
      {list.length ? (
        <div className="post-list">
          {list.map(item => <PostCard key={item.id} post={item} user={user} onDelete={remove} onNavigate={onNavigate} />)}
        </div>
      ) : (
        <EmptyState icon={MessageCircle} title="No posts yet" text="Be the first to share something with the community." />
      )}
      {compact && posts.length > 4 && <button className="posts-more" onClick={() => onNavigate?.({page: 'posts'})}>See all {posts.length} posts →</button>}
    </div>
  );
}
