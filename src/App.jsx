import { motion, AnimatePresence } from 'framer-motion';
import gsap from 'gsap';
import { useEffect, useRef, useState } from 'react';

const STYLE_OPTIONS = [
  'Professional',
  'Funny',
  'Cool',
  'Casual',
  'Savage',
  'Hype',
  'Simple',
  'Smart',
];

const STORAGE_KEY = 'tweaked-draft-folders';

const DEFAULT_FOLDERS = [
  { id: 'general', name: 'General', drafts: [] },
  { id: 'ideas', name: 'Ideas', drafts: [] },
  { id: 'bangers', name: 'Bangers', drafts: [] },
];

const createId = (prefix) =>
  `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

const createExpandedState = (folders) =>
  folders.reduce((state, folder) => {
    state[folder.id] = true;
    return state;
  }, {});

const truncateText = (text, length = 92) =>
  text.length > length ? `${text.slice(0, length).trimEnd()}...` : text;

const formatSavedAt = (savedAt) =>
  new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(savedAt));

const normalizeFolders = (value) => {
  if (!Array.isArray(value) || value.length === 0) {
    return DEFAULT_FOLDERS;
  }

  const sanitized = value
    .map((folder) => {
      if (!folder || typeof folder !== 'object') {
        return null;
      }

      return {
        id:
          typeof folder.id === 'string' && folder.id.trim()
            ? folder.id
            : createId('folder'),
        name:
          typeof folder.name === 'string' && folder.name.trim()
            ? folder.name.trim()
            : 'Untitled',
        drafts: Array.isArray(folder.drafts)
          ? folder.drafts
              .map((draft) => {
                if (!draft || typeof draft !== 'object') {
                  return null;
                }

                return {
                  id:
                    typeof draft.id === 'string' && draft.id.trim()
                      ? draft.id
                      : createId('draft'),
                  text:
                    typeof draft.text === 'string' ? draft.text.trim() : '',
                  savedAt:
                    typeof draft.savedAt === 'number'
                      ? draft.savedAt
                      : Date.now(),
                };
              })
              .filter((draft) => draft && draft.text)
          : [],
      };
    })
    .filter(Boolean);

  return sanitized.length > 0 ? sanitized : DEFAULT_FOLDERS;
};

const loadStoredFolders = () => {
  if (typeof window === 'undefined') {
    return DEFAULT_FOLDERS;
  }

  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    if (!stored) {
      return DEFAULT_FOLDERS;
    }

    return normalizeFolders(JSON.parse(stored));
  } catch {
    return DEFAULT_FOLDERS;
  }
};

const parseStreamEvent = (chunk, onText) => {
  const dataLines = chunk
    .split('\n')
    .filter((line) => line.startsWith('data:'))
    .map((line) => line.replace(/^data:\s?/, '').trim())
    .filter(Boolean);

  if (dataLines.length === 0) {
    return;
  }

  const data = dataLines.join('\n');

  if (data === '[DONE]') {
    return;
  }

  const payload = JSON.parse(data);

  if (payload.type === 'error') {
    throw new Error(payload.error?.message || 'Anthropic request failed.');
  }

  if (payload.type === 'content_block_delta') {
    const token = payload.delta?.text || '';
    if (token) {
      onText(token);
    }
  }
};

export default function App() {
  const initialFoldersRef = useRef(loadStoredFolders());
  const textareaRef = useRef(null);
  const streamValueRef = useRef('');
  const abortControllerRef = useRef(null);

  const [composerText, setComposerText] = useState('');
  const [selectedStyle, setSelectedStyle] = useState(STYLE_OPTIONS[0]);
  const [rewrittenTweet, setRewrittenTweet] = useState('');
  const [isRewriting, setIsRewriting] = useState(false);
  const [rewriteError, setRewriteError] = useState('');
  const [folders, setFolders] = useState(initialFoldersRef.current);
  const [expandedFolders, setExpandedFolders] = useState(() =>
    createExpandedState(initialFoldersRef.current),
  );
  const [isSaveModalOpen, setIsSaveModalOpen] = useState(false);
  const [toast, setToast] = useState(null);

  const characterCount = composerText.length;
  const totalDraftCount = folders.reduce(
    (count, folder) => count + folder.drafts.length,
    0,
  );
  const hasRewrite = Boolean(rewrittenTweet.trim());
  const showOutputCard = isRewriting || hasRewrite || Boolean(rewriteError);
  const canRewrite =
    composerText.trim().length > 0 && characterCount <= 280 && !isRewriting;

  const showToast = (message) => {
    setToast({ id: createId('toast'), message });
  };

  useEffect(() => {
    gsap.fromTo(
      '.tweaked-card',
      { opacity: 0, y: 20 },
      { opacity: 1, y: 0, duration: 0.4, stagger: 0.08, ease: 'power2.out' },
    );
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') {
      return;
    }

    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(folders));
    } catch {
      // Ignore persistence errors and keep the app interactive.
    }
  }, [folders]);

  useEffect(() => {
    setExpandedFolders((current) => {
      const next = { ...current };
      let changed = false;

      folders.forEach((folder) => {
        if (!(folder.id in next)) {
          next[folder.id] = true;
          changed = true;
        }
      });

      Object.keys(next).forEach((folderId) => {
        if (!folders.some((folder) => folder.id === folderId)) {
          delete next[folderId];
          changed = true;
        }
      });

      return changed ? next : current;
    });
  }, [folders]);

  useEffect(() => {
    if (!toast) {
      return undefined;
    }

    const timeoutId = window.setTimeout(() => {
      setToast(null);
    }, 2000);

    return () => window.clearTimeout(timeoutId);
  }, [toast]);

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
    };
  }, []);

  const handleUseText = (text) => {
    setComposerText(text);
    setRewriteError('');
    textareaRef.current?.focus();
    showToast('Loaded into composer.');
  };

  const handleDeleteDraft = (folderId, draftId) => {
    setFolders((currentFolders) =>
      currentFolders.map((folder) =>
        folder.id === folderId
          ? {
              ...folder,
              drafts: folder.drafts.filter((draft) => draft.id !== draftId),
            }
          : folder,
      ),
    );
    showToast('Draft deleted.');
  };

  const handleAddFolder = () => {
    const name = window.prompt('Name your new folder:')?.trim();

    if (!name) {
      return;
    }

    if (folders.some((folder) => folder.name.toLowerCase() === name.toLowerCase())) {
      showToast('Folder already exists.');
      return;
    }

    const slug = name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '');

    let id = slug || createId('folder');
    let suffix = 1;

    while (folders.some((folder) => folder.id === id)) {
      id = `${slug}-${suffix}`;
      suffix += 1;
    }

    setFolders((currentFolders) => [
      ...currentFolders,
      { id, name, drafts: [] },
    ]);
    setExpandedFolders((current) => ({ ...current, [id]: true }));
    showToast('Folder added.');
  };

  const handleSaveDraft = (folderId) => {
    const text = rewrittenTweet.trim();

    if (!text) {
      showToast('Nothing to save yet.');
      return;
    }

    setFolders((currentFolders) =>
      currentFolders.map((folder) =>
        folder.id === folderId
          ? {
              ...folder,
              drafts: [
                {
                  id: createId('draft'),
                  text,
                  savedAt: Date.now(),
                },
                ...folder.drafts,
              ],
            }
          : folder,
      ),
    );

    setIsSaveModalOpen(false);
    showToast('Draft saved.');
  };

  const handlePostToX = () => {
    const text = rewrittenTweet.trim();

    if (!text) {
      showToast('Rewrite something first.');
      return;
    }

    window.open(
      `https://twitter.com/intent/tweet?text=${encodeURIComponent(text)}`,
      '_blank',
      'noopener,noreferrer',
    );
  };

  const handleRewrite = async () => {
    if (!composerText.trim()) {
      showToast('Write a draft first.');
      return;
    }

    if (characterCount > 280) {
      showToast('Your draft is over 280 characters.');
      return;
    }

    const apiKey = import.meta.env.VITE_ANTHROPIC_API_KEY;

    if (!apiKey) {
      setRewriteError('Missing VITE_ANTHROPIC_API_KEY.');
      setRewrittenTweet('');
      showToast('Missing Anthropic API key.');
      return;
    }

    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    streamValueRef.current = '';
    setRewriteError('');
    setRewrittenTweet('');
    setIsRewriting(true);

    try {
      const response = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'anthropic-version': '2023-06-01',
          'anthropic-dangerous-direct-browser-access': 'true',
          'x-api-key': apiKey,
        },
        body: JSON.stringify({
          model: 'claude-sonnet-4-20250514',
          max_tokens: 180,
          stream: true,
          system: `You are Tweaked, an AI tweet rewriter. Rewrite the user's draft in a ${selectedStyle.toLowerCase()} style. Fix spelling, grammar, and punctuation. Keep the result under 280 characters. Return only the rewritten tweet.`,
          messages: [
            {
              role: 'user',
              content: [
                {
                  type: 'text',
                  text: composerText,
                },
              ],
            },
          ],
        }),
        signal: controller.signal,
      });

      if (!response.ok) {
        const message = await response.text();
        throw new Error(message || 'Anthropic request failed.');
      }

      if (!response.body) {
        throw new Error('Streaming response not available.');
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();

        if (done) {
          break;
        }

        buffer += decoder.decode(value, { stream: true });
        const events = buffer.split('\n\n');
        buffer = events.pop() || '';

        events.forEach((eventChunk) => {
          parseStreamEvent(eventChunk, (token) => {
            streamValueRef.current += token;
            setRewrittenTweet(streamValueRef.current);
          });
        });
      }

      buffer += decoder.decode();

      if (buffer.trim()) {
        buffer
          .split('\n\n')
          .filter(Boolean)
          .forEach((eventChunk) => {
            parseStreamEvent(eventChunk, (token) => {
              streamValueRef.current += token;
              setRewrittenTweet(streamValueRef.current);
            });
          });
      }

      setRewrittenTweet(streamValueRef.current.trim());
      showToast('Rewrite ready.');
    } catch (error) {
      if (error.name === 'AbortError') {
        return;
      }

      const message =
        typeof error.message === 'string' && error.message.trim()
          ? error.message
          : 'Rewrite failed.';

      setRewriteError(message);
      showToast(message);
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
      }

      setIsRewriting(false);
    }
  };

  return (
    <div
      className="min-h-screen bg-[#0a0a0f] text-white"
      style={{ fontFamily: 'Inter, sans-serif' }}
    >
      <div className="pointer-events-none fixed inset-0 overflow-hidden">
        <div className="absolute left-[18%] top-[-10%] h-80 w-80 rounded-full bg-[#1d9bf0]/10 blur-3xl" />
        <div className="absolute bottom-[-10%] right-[-5%] h-[26rem] w-[26rem] rounded-full bg-cyan-400/5 blur-3xl" />
      </div>

      <div className="relative mx-auto flex min-h-screen max-w-7xl flex-col px-4 py-6 sm:px-6 lg:px-8">
        <header className="mb-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl border border-[#1d9bf0]/20 bg-[#1d9bf0]/12 text-lg font-semibold text-[#1d9bf0] shadow-[0_0_30px_rgba(29,155,240,0.18)]">
              T
            </div>
            <div>
              <p className="text-sm uppercase tracking-[0.28em] text-[#1d9bf0]/70">
                AI Tweet Rewriter
              </p>
              <h1 className="text-2xl font-semibold tracking-tight text-white">
                Tweaked
              </h1>
            </div>
          </div>

          <div className="rounded-full border border-white/[0.08] bg-white/[0.04] px-4 py-2 text-sm font-medium text-gray-300 backdrop-blur-xl">
            {totalDraftCount} draft{totalDraftCount === 1 ? '' : 's'}
          </div>
        </header>

        <main className="grid flex-1 grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1.55fr)_minmax(320px,0.95fr)]">
          <section className="space-y-6">
            <div className="tweaked-card rounded-2xl border border-white/[0.06] bg-gradient-to-br from-white/[0.04] to-white/[0.01] p-5 shadow-[0_8px_32px_rgba(0,0,0,0.4)] backdrop-blur-xl transition-all duration-300 hover:border-white/[0.1] hover:from-white/[0.06] hover:to-white/[0.02] hover:shadow-[0_12px_40px_rgba(0,0,0,0.5)] sm:p-6">
              <div className="mb-5 flex items-start justify-between gap-4">
                <div>
                  <p className="text-sm uppercase tracking-[0.24em] text-[#1d9bf0]/75">
                    Composer
                  </p>
                  <h2 className="mt-2 text-2xl font-semibold text-white">
                    Turn rough drafts into sharper posts.
                  </h2>
                </div>

                <span
                  className={`text-sm font-medium ${
                    characterCount > 280
                      ? 'text-red-400'
                      : characterCount >= 240
                        ? 'text-amber-300'
                        : 'text-gray-400'
                  }`}
                >
                  {characterCount}/280
                </span>
              </div>

              <div className="rounded-2xl border border-white/[0.04] bg-black/40 p-4 shadow-[inset_4px_4px_8px_rgba(0,0,0,0.5),inset_-2px_-2px_6px_rgba(255,255,255,0.02)]">
                <textarea
                  ref={textareaRef}
                  value={composerText}
                  onChange={(event) => setComposerText(event.target.value)}
                  className="min-h-[210px] w-full resize-none bg-transparent text-base leading-7 text-white outline-none placeholder:text-gray-500"
                  placeholder="Drop in a rough tweet, thread opener, or half-baked idea..."
                />
              </div>

              <div className="mt-5">
                <div className="mb-3 flex items-center justify-between gap-4">
                  <p className="text-sm font-medium text-gray-400">
                    Pick a rewrite style
                  </p>
                  <span className="text-sm text-[#1d9bf0]">{selectedStyle}</span>
                </div>

                <div className="flex flex-wrap gap-2">
                  {STYLE_OPTIONS.map((style) => {
                    const isActive = style === selectedStyle;

                    return (
                      <motion.button
                        key={style}
                        type="button"
                        onClick={() => setSelectedStyle(style)}
                        whileTap={{ scale: 0.96 }}
                        transition={{ type: 'spring', stiffness: 420, damping: 26 }}
                        className={`rounded-full border px-3 py-2 text-sm font-medium transition-all duration-300 ${
                          isActive
                            ? 'border-[#1d9bf0]/60 bg-[#1d9bf0]/10 text-[#1d9bf0]'
                            : 'border-white/[0.08] bg-white/[0.02] text-gray-400'
                        }`}
                      >
                        {style}
                      </motion.button>
                    );
                  })}
                </div>
              </div>

              <motion.button
                type="button"
                onClick={handleRewrite}
                disabled={!canRewrite}
                whileHover={{ scale: canRewrite ? 1.02 : 1 }}
                whileTap={{ scale: canRewrite ? 0.96 : 1 }}
                transition={{ type: 'spring', stiffness: 500, damping: 30 }}
                className={`mt-6 flex w-full items-center justify-center gap-3 rounded-xl px-4 py-3.5 font-semibold text-white ${
                  canRewrite
                    ? 'bg-[#1d9bf0] shadow-[0_16px_32px_rgba(29,155,240,0.35)]'
                    : 'cursor-not-allowed bg-[#1d9bf0]/40'
                }`}
              >
                {isRewriting ? (
                  <>
                    <span className="h-5 w-5 rounded-full border-2 border-white/30 border-t-white animate-spin" />
                    Rewriting...
                  </>
                ) : (
                  'AI Rewrite'
                )}
              </motion.button>
            </div>

            <AnimatePresence initial={false}>
              {showOutputCard ? (
                <motion.div
                  key="output"
                  initial={{ opacity: 0, y: 24 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: 24 }}
                  transition={{ duration: 0.24, ease: 'easeOut' }}
                  className="tweaked-card rounded-2xl border border-white/[0.06] bg-gradient-to-br from-white/[0.04] to-white/[0.01] p-5 shadow-[0_8px_32px_rgba(0,0,0,0.4)] backdrop-blur-xl transition-all duration-300 hover:border-white/[0.1] hover:from-white/[0.06] hover:to-white/[0.02] hover:shadow-[0_12px_40px_rgba(0,0,0,0.5)] sm:p-6"
                >
                  <div className="mb-4 flex items-center justify-between gap-4">
                    <div>
                      <p className="text-sm uppercase tracking-[0.24em] text-[#1d9bf0]/75">
                        Output
                      </p>
                      <h2 className="mt-2 text-2xl font-semibold text-white">
                        Live rewrite
                      </h2>
                    </div>
                    {hasRewrite ? (
                      <span className="rounded-full border border-white/[0.08] bg-white/[0.04] px-3 py-1 text-xs uppercase tracking-[0.2em] text-gray-400">
                        Ready
                      </span>
                    ) : null}
                  </div>

                  <div className="min-h-[180px] rounded-2xl border border-white/[0.04] bg-black/35 p-4 shadow-[inset_4px_4px_8px_rgba(0,0,0,0.5),inset_-2px_-2px_6px_rgba(255,255,255,0.02)]">
                    <p
                      className={`whitespace-pre-wrap text-lg leading-8 ${
                        rewriteError ? 'text-rose-300' : 'text-gray-50'
                      }`}
                    >
                      {rewriteError || rewrittenTweet || 'Waiting for rewrite stream...'}
                      {isRewriting && !rewriteError ? (
                        <motion.span
                          aria-hidden="true"
                          animate={{ opacity: [0, 1, 0] }}
                          transition={{ repeat: Infinity, duration: 0.9 }}
                          className="ml-1 inline-block h-5 w-2 rounded-full bg-[#1d9bf0]"
                        />
                      ) : null}
                    </p>
                  </div>

                  <div className="mt-5 flex flex-col gap-3 sm:flex-row">
                    <button
                      type="button"
                      onClick={handlePostToX}
                      disabled={!hasRewrite}
                      className={`flex-1 rounded-xl px-4 py-3 text-sm font-semibold transition-all duration-300 ${
                        hasRewrite
                          ? 'bg-[#1d9bf0] text-white shadow-[0_12px_24px_rgba(29,155,240,0.28)]'
                          : 'cursor-not-allowed bg-[#1d9bf0]/25 text-white/60'
                      }`}
                    >
                      Post to X
                    </button>
                    <button
                      type="button"
                      onClick={() => setIsSaveModalOpen(true)}
                      disabled={!hasRewrite}
                      className={`flex-1 rounded-xl border px-4 py-3 text-sm font-semibold transition-all duration-300 ${
                        hasRewrite
                          ? 'border-white/[0.08] bg-white/[0.03] text-gray-100 hover:border-white/[0.12] hover:bg-white/[0.05]'
                          : 'cursor-not-allowed border-white/[0.06] bg-white/[0.02] text-gray-500'
                      }`}
                    >
                      Save Draft
                    </button>
                    <button
                      type="button"
                      onClick={() => handleUseText(rewrittenTweet)}
                      disabled={!hasRewrite}
                      className={`flex-1 rounded-xl border px-4 py-3 text-sm font-semibold transition-all duration-300 ${
                        hasRewrite
                          ? 'border-white/[0.08] bg-white/[0.03] text-gray-100 hover:border-white/[0.12] hover:bg-white/[0.05]'
                          : 'cursor-not-allowed border-white/[0.06] bg-white/[0.02] text-gray-500'
                      }`}
                    >
                      Use This
                    </button>
                  </div>
                </motion.div>
              ) : null}
            </AnimatePresence>
          </section>

          <aside className="tweaked-card rounded-2xl border border-white/[0.06] bg-gradient-to-br from-white/[0.04] to-white/[0.01] p-5 shadow-[0_8px_32px_rgba(0,0,0,0.4)] backdrop-blur-xl transition-all duration-300 hover:border-white/[0.1] hover:from-white/[0.06] hover:to-white/[0.02] hover:shadow-[0_12px_40px_rgba(0,0,0,0.5)] sm:p-6">
            <div className="flex items-center justify-between gap-4">
              <div>
                <p className="text-sm uppercase tracking-[0.24em] text-[#1d9bf0]/75">
                  Draft Folders
                </p>
                <h2 className="mt-2 text-2xl font-semibold text-white">
                  Saved rewrites
                </h2>
              </div>

              <button
                type="button"
                onClick={handleAddFolder}
                className="rounded-xl border border-white/[0.08] bg-white/[0.03] px-4 py-2 text-sm font-semibold text-gray-100 transition-all duration-300 hover:border-white/[0.12] hover:bg-white/[0.05]"
              >
                Add New Folder
              </button>
            </div>

            <div className="mt-5 space-y-3">
              {folders.map((folder) => {
                const isExpanded = expandedFolders[folder.id] ?? true;

                return (
                  <div
                    key={folder.id}
                    className="rounded-2xl border border-white/[0.06] bg-white/[0.03] shadow-[0_6px_22px_rgba(0,0,0,0.28)]"
                  >
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedFolders((current) => ({
                          ...current,
                          [folder.id]: !isExpanded,
                        }))
                      }
                      className="flex w-full items-center justify-between gap-4 px-4 py-4 text-left"
                    >
                      <div>
                        <h3 className="text-base font-semibold text-white">
                          {folder.name}
                        </h3>
                        <p className="mt-1 text-sm text-gray-400">
                          {folder.drafts.length} saved draft
                          {folder.drafts.length === 1 ? '' : 's'}
                        </p>
                      </div>

                      <motion.span
                        animate={{ rotate: isExpanded ? 180 : 0 }}
                        transition={{ type: 'spring', stiffness: 360, damping: 22 }}
                        className="text-gray-400"
                      >
                        v
                      </motion.span>
                    </button>

                    <AnimatePresence initial={false}>
                      {isExpanded ? (
                        <motion.div
                          key={`${folder.id}-content`}
                          initial={{ height: 0, opacity: 0 }}
                          animate={{ height: 'auto', opacity: 1 }}
                          exit={{ height: 0, opacity: 0 }}
                          transition={{ duration: 0.2, ease: 'easeOut' }}
                          className="overflow-hidden"
                        >
                          <div className="space-y-3 border-t border-white/[0.05] px-4 pb-4 pt-3">
                            {folder.drafts.length === 0 ? (
                              <div className="rounded-xl border border-dashed border-white/[0.08] bg-black/20 px-4 py-5 text-sm text-gray-500">
                                No drafts saved here yet.
                              </div>
                            ) : (
                              folder.drafts.map((draft) => (
                                <div
                                  key={draft.id}
                                  className="rounded-xl border border-white/[0.05] bg-black/25 p-3 shadow-[0_4px_18px_rgba(0,0,0,0.18)]"
                                >
                                  <p className="text-sm leading-6 text-gray-200">
                                    {truncateText(draft.text)}
                                  </p>
                                  <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                                    <span className="text-xs uppercase tracking-[0.18em] text-gray-500">
                                      {formatSavedAt(draft.savedAt)}
                                    </span>
                                    <div className="flex items-center gap-2">
                                      <button
                                        type="button"
                                        onClick={() => handleUseText(draft.text)}
                                        className="rounded-lg border border-white/[0.08] bg-white/[0.03] px-3 py-2 text-xs font-semibold text-gray-100 transition-all duration-300 hover:border-white/[0.12] hover:bg-white/[0.05]"
                                      >
                                        Use
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          handleDeleteDraft(folder.id, draft.id)
                                        }
                                        className="rounded-lg border border-red-400/20 bg-red-500/10 px-3 py-2 text-xs font-semibold text-red-300 transition-all duration-300 hover:border-red-400/35 hover:bg-red-500/15"
                                      >
                                        Delete
                                      </button>
                                    </div>
                                  </div>
                                </div>
                              ))
                            )}
                          </div>
                        </motion.div>
                      ) : null}
                    </AnimatePresence>
                  </div>
                );
              })}
            </div>
          </aside>
        </main>
      </div>

      <AnimatePresence>
        {isSaveModalOpen ? (
          <motion.div
            key="save-modal"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-40 flex items-end justify-center bg-black/50 px-4 pb-4 pt-12 backdrop-blur-sm"
          >
            <motion.div
              initial={{ opacity: 0, y: 90 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 90 }}
              transition={{ type: 'spring', stiffness: 280, damping: 26 }}
              className="w-full max-w-xl rounded-3xl border border-white/[0.08] bg-[#11111a]/95 p-5 shadow-[0_24px_64px_rgba(0,0,0,0.6)] backdrop-blur-2xl sm:p-6"
            >
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className="text-sm uppercase tracking-[0.24em] text-[#1d9bf0]/75">
                    Save Draft
                  </p>
                  <h2 className="mt-2 text-2xl font-semibold text-white">
                    Pick a folder
                  </h2>
                </div>

                <button
                  type="button"
                  onClick={() => setIsSaveModalOpen(false)}
                  className="rounded-xl border border-white/[0.08] bg-white/[0.03] px-3 py-2 text-sm font-semibold text-gray-200 transition-all duration-300 hover:border-white/[0.12] hover:bg-white/[0.05]"
                >
                  Close
                </button>
              </div>

              <div className="mt-5 space-y-3">
                {folders.map((folder) => (
                  <button
                    key={folder.id}
                    type="button"
                    onClick={() => handleSaveDraft(folder.id)}
                    className="flex w-full items-center justify-between rounded-2xl border border-white/[0.08] bg-white/[0.04] px-4 py-4 text-left transition-all duration-300 hover:border-[#1d9bf0]/35 hover:bg-[#1d9bf0]/10"
                  >
                    <div>
                      <p className="text-base font-semibold text-white">
                        {folder.name}
                      </p>
                      <p className="mt-1 text-sm text-gray-400">
                        {folder.drafts.length} draft
                        {folder.drafts.length === 1 ? '' : 's'}
                      </p>
                    </div>
                    <span className="text-sm font-semibold text-[#1d9bf0]">
                      Save here
                    </span>
                  </button>
                ))}
              </div>
            </motion.div>
          </motion.div>
        ) : null}
      </AnimatePresence>

      <AnimatePresence>
        {toast ? (
          <motion.div
            key={toast.id}
            initial={{ opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 18 }}
            transition={{ duration: 0.2, ease: 'easeOut' }}
            className="fixed bottom-6 left-1/2 z-50 -translate-x-1/2 px-4"
          >
            <div className="rounded-full border border-white/[0.08] bg-white/[0.08] px-4 py-3 text-sm font-medium text-white shadow-[0_12px_32px_rgba(0,0,0,0.45)] backdrop-blur-xl">
              {toast.message}
            </div>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}
