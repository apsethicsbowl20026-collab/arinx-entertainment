import React, {useEffect, useState} from 'react';
import {ArrowRight, Check, Code2, Copy, Loader2, Play, Sparkles, Wand2, Zap} from 'lucide-react';
import {CATEGORIES, api, cx} from './lib.js';
import {RoleBadge} from './components.jsx';

const EXAMPLES = [
  {
    label: 'Waveform',
    prompt: 'Turn this into a cinematic pulsing blue waveform with a slow camera drift and soft grain.',
    code: 'const wave = (x, t) => Math.sin(x * 0.04 + t) * 40;\nfor (let t = 0; t < 6; t += 0.1) draw(wave, t);'
  },
  {
    label: 'Sorting',
    prompt: 'Animate this sorting algorithm as glowing bars finding their order, deep blue background.',
    code: 'for (let i = 0; i < items.length; i++)\n  if (items[i] > items[i + 1]) swap(i, i + 1);'
  },
  {
    label: 'Starfield',
    prompt: 'Make a calm starfield from this loop with glowing cyan particles drifting into a spiral.',
    code: 'while (true) {\n  stars.forEach(s => s.move().twinkle());\n  render(stars);\n}'
  }
];

export function ArinxAI({onOpen, onCreated, notify}) {
  const [form, setForm] = useState({prompt: '', code: '', title: '', category: 'Technology', durationSec: 30});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);
  const [copied, setCopied] = useState(false);
  const [liveText, setLiveText] = useState('');
  const [liveStatus, setLiveStatus] = useState('');
  const [models, setModels] = useState([{id: 'kilo-auto/free', name: 'Kilo Auto Free'}]);
  const [providers, setProviders] = useState([{id: 'kilo', label: 'Kilo keyless', needsKey: false}]);
  const [provider, setProvider] = useState('kilo');
  const [model, setModel] = useState('kilo-auto/free');
  const [apiKey, setApiKey] = useState('');
  const [baseUrl, setBaseUrl] = useState('');
  const update = key => event => setForm(current => ({...current, [key]: event.target.value}));

  useEffect(() => {
    api('arinx-ai/models').then(data => {
      setModels(data.models || []);
      setProviders(data.providers || []);
    }).catch(() => {});
  }, []);

  const activeProvider = providers.find(item => item.id === provider) || {label: provider, needsKey: false};

  const generate = async event => {
    event.preventDefault();
    if (!form.prompt.trim() && !form.code.trim()) { setError('Describe an idea or paste some code first.'); return; }
    setBusy(true); setError(''); setResult(null); setLiveText(''); setLiveStatus('Connecting to Kilo…');
    try {
      const response = await fetch('/api/arinx-ai/stream', {
        method: 'POST',
        credentials: 'include',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({...form, provider, model, apiKey, baseUrl})
      });
      if (!response.ok || !response.body) {
        let message = `Arinx AI failed (${response.status}).`;
        try { const data = await response.json(); message = data.error || message; } catch { /* ignore */ }
        throw new Error(message);
      }
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let finished = null;
      let streamed = '';
      for (;;) {
        const {done, value} = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, {stream: true});
        const lines = buffer.split('\n');
        buffer = lines.pop() || '';
        for (const line of lines) {
          if (!line.trim()) continue;
          let payload;
          try { payload = JSON.parse(line); } catch { continue; }
          if (payload.type === 'status') setLiveStatus(payload.message || 'Working…');
          else if (payload.type === 'delta') {
            streamed += payload.text || '';
            setLiveText(streamed.slice(-18000));
            setLiveStatus(`${activeProvider.label} connected · receiving scene…`);
          } else if (payload.type === 'done') finished = payload.video;
          else if (payload.type === 'error') throw new Error(payload.message || 'Arinx AI failed while streaming.');
        }
      }
      if (!finished) throw new Error('Kilo stopped before finishing the scene. Please try again.');
      setResult(finished);
      setLiveStatus('Scene ready — tap Open in player to watch.');
      notify('Arinx AI made your video');
      if (onCreated) await onCreated(finished);
    } catch (err) { setError(err.message); setLiveStatus(''); }
    finally { setBusy(false); }
  };

  const copyLink = async () => {
    if (!result) return;
    try {
      await navigator.clipboard.writeText(`${location.origin}/?v=${result.id}`);
      setCopied(true);
      notify('Link copied');
      setTimeout(() => setCopied(false), 2000);
    } catch { notify('Copy failed — use the address bar after opening the video.', 'error'); }
  };

  return (
    <div className="ai-page">
      <header className="ai-head">
        <div>
          <span className="eyebrow"><Sparkles size={13} />ARINX AI · KEYLESS STUDIO</span>
          <h1>Turn code into motion.</h1>
          <p>Paste a snippet or describe an idea. Arinx AI writes an animated scene and ARINX plays it as a video — no API key, no bucket, no sign-in needed.</p>
        </div>
        <div className="ai-badge glass"><Zap size={16} /><span><b>{activeProvider.label}</b><small>{activeProvider.needsKey ? 'bring your own key' : 'keyless · anyone can create'}</small></span></div>
      </header>

      <div className="ai-grid">
        <form className="glass ai-editor" onSubmit={generate}>
          <div className="ai-section-head">
            <span><Code2 size={16} />Your source</span>
            <div className="ai-examples">
              {EXAMPLES.map(example => (
                <button type="button" key={example.label} onClick={() => setForm(current => ({...current, prompt: example.prompt, code: example.code, title: example.label + ' study'}))}>{example.label}</button>
              ))}
            </div>
          </div>
          <label className="field">
            <span>What should the video show?</span>
            <div className="field-control"><textarea rows={2} value={form.prompt} onChange={update('prompt')} placeholder="Animate a blue waveform that grows into a city skyline…" maxLength={2000} /></div>
          </label>
          <label className="field">
            <span>Code or subject <em>optional</em></span>
            <div className="field-control ai-code"><textarea rows={7} value={form.code} onChange={update('code')} placeholder={'function frame(t) {\n  return Math.sin(t) * 42;\n}'} maxLength={16000} spellCheck={false} /></div>
          </label>
          <div className="ai-fields">
            <label className="field">
              <span>Title <em>optional</em></span>
              <div className="field-control"><input value={form.title} onChange={update('title')} placeholder="Leave blank — AI decides" maxLength={120} /></div>
            </label>
            <label className="field">
              <span>Category</span>
              <div className="field-control"><select value={form.category} onChange={update('category')}>{CATEGORIES.filter(c => c !== 'All').map(c => <option key={c}>{c}</option>)}</select></div>
            </label>
          </div>
          <label className="field ai-duration">
            <span>Length: <b>{form.durationSec}s</b></span>
            <input type="range" min="10" max="120" step="5" value={form.durationSec} onChange={update('durationSec')} />
          </label>
          <div className="ai-provider-grid">
            <label className="field">
              <span>AI provider</span>
              <div className="field-control">
                <select value={provider} onChange={event => {
                  const next = event.target.value;
                  setProvider(next);
                  setModel(next === 'kilo' ? 'kilo-auto/free' : '');
                }}>
                  {providers.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
                </select>
              </div>
            </label>
            <label className="field">
              <span>Model</span>
              <div className="field-control">
                {provider === 'kilo' ? (
                  <select value={model} onChange={event => setModel(event.target.value)}>
                    {models.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
                  </select>
                ) : (
                  <input value={model} onChange={event => setModel(event.target.value)} placeholder="e.g. gpt-4o-mini, claude-sonnet-4" />
                )}
              </div>
            </label>
            {activeProvider.needsKey && (
              <label className="field ai-key-field">
                <span>Your API key <em>never stored — sent only for this request</em></span>
                <div className="field-control"><input type="password" value={apiKey} onChange={event => setApiKey(event.target.value)} placeholder="sk-…" autoComplete="off" /></div>
              </label>
            )}
            {provider === 'custom' && (
              <label className="field ai-key-field">
                <span>Custom OpenAI-compatible endpoint</span>
                <div className="field-control"><input value={baseUrl} onChange={event => setBaseUrl(event.target.value)} placeholder="https://your-host/v1/chat/completions" /></div>
              </label>
            )}
          </div>
          {error && <div className="form-error">{error}</div>}
          <button className="btn btn-primary btn-wide btn-lg" disabled={busy}>
            {busy ? <Loader2 size={18} className="spin" /> : <Wand2 size={18} />}
            {busy ? 'Directing your scene…' : 'Generate video'}
          </button>
          <p className="ai-note">Free Kilo routing is rate-limited by IP (~200 requests/hour). Scenes are stored in ARINX and playable by everyone.</p>
        </form>

        <section className="glass ai-preview">
          <header className="ai-section-head">
            <span><Play size={15} />{busy ? 'Live output from Kilo' : 'Preview'}</span>
            {result && <span className="ai-ready"><Check size={13} />Ready</span>}
          </header>
          {(busy || liveText) && (
            <div className="ai-live" aria-live="polite">
              <div className="ai-live-bar"><span className="dot" /><b>{liveStatus || 'Live from Kilo…'}</b>{liveText && <span>{liveText.length.toLocaleString()} chars</span>}</div>
              {busy && <div className="ai-progress"><i /></div>}
              <pre>{liveText || 'Waiting for Kilo tokens…'}</pre>
            </div>
          )}
          {result ? (
            <>
              <div className="ai-frame-wrap">
                <iframe className="ai-frame" src={result.embed.url} title={result.title} sandbox="" />
              </div>
              <div className="ai-result-copy">
                <h2>{result.title}</h2>
                <p>{result.description}</p>
                <div className="ai-result-meta">
                  <span>{result.author} <RoleBadge role={result.authorRole} /></span>
                  <span>·</span>
                  <span>{result.durationSec}s</span>
                  <span>·</span>
                  <span>{result.model}</span>
                </div>
                <div className="ai-result-actions">
                  <button className="btn btn-primary" onClick={() => onOpen(result)}><Play size={15} />Open in player</button>
                  <button className="btn btn-glass" onClick={copyLink}>{copied ? <Check size={15} /> : <Copy size={15} />}{copied ? 'Copied' : 'Copy link'}</button>
                </div>
              </div>
            </>
          ) : (
            <div className="ai-placeholder">
              <span className="ai-orbit"><Sparkles size={26} /></span>
              <b>Your scene appears here</b>
              <p>AI-written HTML/CSS animation, rendered fullscreen in a safe frame.</p>
              <span className="ai-steps"><i>1</i>Prompt or code <ArrowRight size={12} /><i>2</i>Kilo auto-free <ArrowRight size={12} /><i>3</i>Playable video</span>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
