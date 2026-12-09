import React, {useMemo, useState} from 'react';
import {Clapperboard, Compass, Film, Radio, Sparkles, UploadCloud} from 'lucide-react';
import {CATEGORIES, greeting} from './lib.js';
import {CategoryPills, EmptyState, ProgressRow, Rail, VideoCard} from './components.jsx';
import {PostsFeed} from './posts.jsx';

export function YouTubeHome({videos, posts = [], progress, saved, onOpen, onNavigate, onUpload, onNeedAuth, onPostsChanged, notify, user}) {
  const [category, setCategory] = useState('All');
  const counts = useMemo(() => {
    const result = {All: videos.length};
    for (const video of videos) result[video.category] = (result[video.category] || 0) + 1;
    return result;
  }, [videos]);
  const shown = category === 'All' ? videos : videos.filter(video => video.category === category);
  const liveList = videos.filter(video => video.live);
  const continueList = Object.entries(progress)
    .map(([id, entry]) => ({video: videos.find(v => v.id === id), entry}))
    .filter(item => item.video && item.entry.t > 5 && (!item.entry.d || item.entry.t < item.entry.d - 12))
    .sort((a, b) => (b.entry.at || 0) - (a.entry.at || 0))
    .slice(0, 8);

  return (
    <div className="yt-home">
      <div className="yt-chips">
        <CategoryPills value={category} onChange={setCategory} counts={counts} />
      </div>

      {liveList.length > 0 && (
        <Rail title="Live now" eyebrow="Happening on ARINX">
          {liveList.map((video, index) => <VideoCard key={video.id} video={video} onOpen={onOpen} index={index} />)}
        </Rail>
      )}

      {shown.length ? (
        <>
          <div className="yt-grid">
            {shown.map((video, index) => <VideoCard key={video.id} video={video} onOpen={onOpen} index={index} />)}
          </div>
          {continueList.length > 0 && (
            <Rail title="Continue watching" eyebrow="Pick up where you left off">
              {continueList.map(({video, entry}) => (
                <ProgressRow key={video.id} video={video} percent={entry.d ? (entry.t / entry.d) * 100 : 0} onOpen={onOpen} />
              ))}
            </Rail>
          )}
          <div className="yt-footnote">
            <Compass size={15} />{greeting()}{user ? `, ${user.name.split(' ')[0]}` : ''} · {videos.length} video{videos.length === 1 ? '' : 's'} in your feed
          </div>
        </>
      ) : (
        <div className="yt-empty-wrap">
          <div className="glass yt-empty">
            <span className="empty-icon"><Film size={28} /></span>
            <span className="eyebrow">{greeting()}{user ? `, ${user.name.split(' ')[0]}` : ''}</span>
            <h1>{videos.length ? `Nothing in ${category} yet` : 'Your feed is a blank canvas.'}</h1>
            <p>
              {videos.length
                ? 'Pick another category above, or be the first to publish here.'
                : 'The seeded video library has been removed. Publish a file, link a video from another host, or let Arinx AI turn your code into a moving scene.'}
            </p>
            <div className="yt-empty-actions">
              <button className="btn btn-primary btn-lg" onClick={() => onNavigate({page: 'ai'})}><Sparkles size={18} />Try Arinx AI</button>
              <button className="btn btn-glass btn-lg" onClick={onUpload}><UploadCloud size={17} />Publish a video</button>
            </div>
            <div className="yt-empty-links">
              <button onClick={() => onNavigate({page: 'shorts'})}><Clapperboard size={14} />Browse Shorts</button>
              <button onClick={() => onNavigate({page: 'search'})}><Compass size={14} />Search everything</button>
            </div>
          </div>
        </div>
      )}

      {posts.length > 0 && (
        <section className="yt-posts-wrap">
          <div className="yt-posts-head"><span className="eyebrow">From the community</span><button onClick={() => onNavigate({page: 'posts'})}>All posts →</button></div>
          <PostsFeed posts={posts} user={user} compact onChanged={onPostsChanged} onNeedAuth={onNeedAuth} notify={notify} onNavigate={onNavigate} />
        </section>
      )}
    </div>
  );
}
