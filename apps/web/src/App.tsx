// @ts-nocheck
import React, { useState, useEffect, useRef, useMemo } from 'react';
import { CaptureTab } from './components/tabs/CaptureTab';
import { KnowledgeTab } from './components/tabs/KnowledgeTab';
import { LearnTab } from './components/tabs/LearnTab';
import { ChatTab } from './components/tabs/ChatTab';
import { DiscoverTab } from './components/tabs/DiscoverTab';
import { CreateTab } from './components/tabs/CreateTab';
import { SettingsModal } from './components/tabs/SettingsModal';
import { PublishTab } from './components/tabs/PublishTab';
import { BrainCircuit, CheckCircle, Compass, FileText, GraduationCap, Key, Layers, Link, Loader2, LogOut, MessageSquare, Plus, Rss, Settings, Sparkles, X, Copy, Trash2, Edit3, Type, Box, Mic, MicOff, Search, Network, List as ListIcon, Workflow, Hash, Volume2, VolumeX, Send, Image as ImageIcon, Briefcase, MessageCircle, Mail, CheckSquare, Square, Download, Printer, Globe, Wand2, Save } from 'lucide-react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Prism as SyntaxHighlighter } from 'react-syntax-highlighter';
import { vscDarkPlus } from 'react-syntax-highlighter/dist/esm/styles/prism';
import BrainTreeMap from './components/BrainTreeMap';
import { RadialMenu, type RadialMenuItem } from './components/RadialMenu';
import { RichTextEditor } from './components/RichTextEditor';
import { ProceduralCover } from './components/ProceduralCover';
import { DiagramViewer } from './components/DiagramViewer';

class ErrorBoundary extends React.Component<{children: React.ReactNode}, {hasError: boolean, error: any}> {
  constructor(props: any) { super(props); this.state = { hasError: false, error: null }; }
  static getDerivedStateFromError(error: any) { return { hasError: true, error }; }
  componentDidCatch(error: any, errorInfo: any) { console.error("React Error:", error, errorInfo); }
  render() {
    if (this.state.hasError) {
      return (
        <div style={{ padding: '20px', background: '#220000', color: '#ffaaaa', minHeight: '100vh', fontFamily: 'monospace' }}>
          <h1>React Crashed!</h1>
          <pre>{this.state.error?.toString()}</pre>
        </div>
      );
    }
    return this.props.children;
  }
}

type InputType = 'URL' | 'TEXT' | 'FILE' | 'VOICE';
type Tab = 'CAPTURE' | 'KNOWLEDGE' | 'LEARN' | 'CHAT' | 'DISCOVER' | 'CREATE' | 'PUBLISH' | 'SETTINGS';
type ContentFormat = 'blog' | 'linkedin' | 'twitter' | 'newsletter' | 'paper';
type WritingStyle = 'professional' | 'conversational' | 'academic';

interface Topic { id: string; name: string; count: number; }
interface Entity { id: string; name: string; type: string; count: number; }
interface Artifact { id: string; title?: string; sourceUrl: string; type: string; status: string; content?: string; summary?: string; createdAt: string; topics: {id: string, name: string}[]; collections?: any[] }
interface ChatMessage { role: 'user' | 'assistant'; content: string; sources?: string[]; agentLogs?: { action: string; status: 'pending'|'done'|'error'; message: string }[]; }

const CodeBlock = ({ inline, className, children, ...props }: any) => {
  const [copied, setCopied] = useState(false);
  const match = /language-(\w+)/.exec(className || '');
  const lang = match ? match[1] : '';
  const codeText = String(children).replace(/\n$/, '');

  if (inline) {
    return <code className="bg-synora-bg px-1.5 py-0.5 rounded text-sm font-mono text-emerald-400" {...props}>{children}</code>;
  }

  return (
    <div className="bg-[#1e1e1e] rounded-xl border border-synora-border overflow-hidden my-4 shadow-lg">
      <div className="bg-synora-surface/50 px-4 py-2 text-xs font-mono border-b border-synora-border text-synora-text-secondary flex justify-between items-center">
        <span>{lang || 'Code'}</span>
        <button 
          onClick={() => {
            navigator.clipboard.writeText(codeText);
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
          }}
          className="flex items-center gap-1.5 hover:text-white transition-colors py-1 px-2 rounded-md hover:bg-synora-bg"
        >
          {copied ? <CheckCircle className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3" />}
          {copied ? 'Copied!' : 'Copy code'}
        </button>
      </div>
      <SyntaxHighlighter
        style={vscDarkPlus as any}
        language={lang}
        PreTag="div"
        customStyle={{ margin: 0, padding: '1rem', background: 'transparent', fontSize: '0.875rem' }}
        {...props}
      >
        {codeText}
      </SyntaxHighlighter>
    </div>
  );
};

function App() {
  // Authentication State
  const [token, setToken] = useState<string | null>(localStorage.getItem('synora_token'));
  const [authMode, setAuthMode] = useState<'LOGIN' | 'REGISTER'>('LOGIN');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [authError, setAuthError] = useState('');
  const [isAuthenticating, setIsAuthenticating] = useState(false);
  const [userPreferences, setUserPreferences] = useState('');
  const [isSavingPreferences, setIsSavingPreferences] = useState(false);

  const [activeTab, setActiveTab] = useState<Tab>('CAPTURE');
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  
  // Capture State
  const [inputType, setInputType] = useState<InputType>('URL');
  const [inputValue, setInputValue] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [status, setStatus] = useState<'idle' | 'success' | 'error'>('idle');
  const [artifactId, setArtifactId] = useState<string | null>(null);

  // Knowledge State
  const [topics, setTopics] = useState<Topic[]>([]);
  const [entities, setEntities] = useState<Entity[]>([]);
  const [artifacts, setArtifacts] = useState<Artifact[]>([]);
  
  // Toast & Persistent Error State
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' | 'info' } | null>(null);
  const toastTimerRef = useRef<any>(null);
  const [persistentErrors, setPersistentErrors] = useState<Array<{
    id: string;
    title: string;
    message: string;
    artifactId?: string;
    taskType?: string;
    timestamp: number;
  }>>(() => {
    try {
      const saved = localStorage.getItem('synora_persistent_errors');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });
  const dismissedErrorIdsRef = useRef<Set<string>>((() => {
    try {
      const saved = localStorage.getItem('synora_dismissed_error_ids');
      return new Set(saved ? JSON.parse(saved) : []);
    } catch {
      return new Set<string>();
    }
  })());
  const [confirmDialog, setConfirmDialog] = useState<{ isOpen: boolean; title: string; message: string; onConfirm: () => void; } | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem('synora_persistent_errors', JSON.stringify(persistentErrors));
    } catch {
      // Ignore storage quota errors
    }
  }, [persistentErrors]);

  const addPersistentError = (error: {
    id?: string;
    title: string;
    message: string;
    artifactId?: string;
    taskType?: string;
    timestamp?: number;
  }) => {
    const id = error.id || `err-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    if (dismissedErrorIdsRef.current.has(id)) return;
    setPersistentErrors((prev) => {
      if (prev.some((e) => e.id === id)) return prev;
      return [
        {
          id,
          title: error.title,
          message: error.message,
          artifactId: error.artifactId,
          taskType: error.taskType,
          timestamp: error.timestamp ?? Date.now(),
        },
        ...prev,
      ];
    });
  };

  const dismissPersistentError = (id: string) => {
    dismissedErrorIdsRef.current.add(id);
    try {
      const ids = Array.from(dismissedErrorIdsRef.current).slice(-200);
      localStorage.setItem('synora_dismissed_error_ids', JSON.stringify(ids));
    } catch {}
    setPersistentErrors((prev) => prev.filter((e) => e.id !== id));
  };

  const clearAllPersistentErrors = () => {
    setPersistentErrors((prev) => {
      for (const err of prev) dismissedErrorIdsRef.current.add(err.id);
      try {
        const ids = Array.from(dismissedErrorIdsRef.current).slice(-200);
        localStorage.setItem('synora_dismissed_error_ids', JSON.stringify(ids));
      } catch {}
      return [];
    });
  };

  const showToast = (message: string, type: 'success' | 'error' | 'info' = 'info', durationMs = 4000) => {
    if (type === 'error') {
      // Errors persist on screen (and survive refreshes) until manually dismissed
      addPersistentError({ title: 'Synora Error', message });
      return;
    }
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    setToast({ message, type });
    toastTimerRef.current = setTimeout(() => setToast(null), durationMs);
  };

  const notifyTaskResult = (
    title: string,
    body: string,
    type: 'success' | 'error' | 'info' = 'info',
    meta: { id?: string; artifactId?: string; taskType?: string; timestamp?: number } = {},
  ) => {
    if (type === 'error') {
      addPersistentError({
        id: meta.id,
        title,
        message: body,
        artifactId: meta.artifactId,
        taskType: meta.taskType,
        timestamp: meta.timestamp,
      });
    } else {
      showToast(body, type, 6000);
    }
    if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted') {
      try {
        new Notification(title, { body });
      } catch {
        // Ignore browser notification errors in restricted contexts
      }
    }
  };

  const requestDesktopNotifications = () => {
    if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'default') {
      Notification.requestPermission().catch(() => {});
    }
  };

  // Title Editing State
  const [editingTitleId, setEditingTitleId] = useState(null);
  const [editingTitleValue, setEditingTitleValue] = useState('');

  /** Rename an artifact title in-place without triggering AI re-processing */
  const renameArtifact = async (id, newTitle) => {
    if (!newTitle.trim()) return;
    try {
      const res = await fetchWithAuth(`${import.meta.env.VITE_API_URL || 'http://localhost:3001'}/capture/${id}/title`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: newTitle.trim() }),
      });
      if (res.ok) {
        setArtifacts((prev) => prev.map((a) => a.id === id ? { ...a, title: newTitle.trim() } : a));
        if (selectedArtifact?.id === id) setSelectedArtifact((prev) => prev ? { ...prev, title: newTitle.trim() } : prev);
        showToast('Title updated', 'success');
      } else {
        showToast('Failed to rename', 'error');
      }
    } catch {
      showToast('Failed to rename', 'error');
    } finally {
      setEditingTitleId(null);
    }
  };

  const [graphData, setGraphData] = useState<{nodes: any[], links: any[]}>({ nodes: [], links: [] });
  const [isLoadingKnowledge, setIsLoadingKnowledge] = useState(false);
  const [isTranslating, setIsTranslating] = useState(false);
  const [translationProgress, setTranslationProgress] = useState<{ current: number; total: number } | null>(null);
  const [isFormatting, setIsFormatting] = useState(false);
  const [formatProgress, setFormatProgress] = useState<{ current: number; total: number } | null>(null);
  const [isGeneratingSummary, setIsGeneratingSummary] = useState(false);
  const [activeTasks, setActiveTasks] = useState<any[]>([]);
  const [clientTasks, setClientTasks] = useState<any[]>([]);
  const [cancellingTaskIds, setCancellingTaskIds] = useState<Set<string>>(new Set());
  const allActiveTasks = useMemo(() => [...activeTasks, ...clientTasks], [activeTasks, clientTasks]);
  const clientTaskControllersRef = useRef<Map<string, AbortController>>(new Map());
  const notifiedTaskIdsRef = useRef<Set<string>>(new Set());
  const sessionMountedAtRef = useRef<number>(Date.now());

  // Tick elapsed time and smooth progress for active client-tracked AI tasks
  useEffect(() => {
    if (clientTasks.length === 0) return;
    const ticker = setInterval(() => {
      setClientTasks((prev) =>
        prev.map((t) => {
          const elapsedSec = Math.max(1, Math.round((Date.now() - t.startedAt) / 1000));
          const expectedSec = Math.max(5, Math.round((t.expectedMs || 20_000) / 1000));
          const percent = Math.min(92, Math.round(10 + 82 * (1 - Math.exp(-elapsedSec / expectedSec))));
          return {
            ...t,
            percent,
            message: `${t.baseMessage} (${elapsedSec}s elapsed)`,
          };
        }),
      );
    }, 1000);
    return () => clearInterval(ticker);
  }, [clientTasks.length]);

  const runTrackedTask = async <T,>(
    meta: {
      taskType: string;
      artifactId?: string;
      artifactTitle: string;
      targetTab?: Tab;
      stage: string;
      message: string;
      expectedMs?: number;
      successMessage?: string;
      failTitle?: string;
    },
    work: (signal?: AbortSignal) => Promise<T>,
  ): Promise<T | undefined> => {
    const taskId = `client-${meta.taskType.toLowerCase()}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const controller = new AbortController();
    clientTaskControllersRef.current.set(taskId, controller);
    const startedAt = Date.now();
    requestDesktopNotifications();
    setClientTasks((prev) => [
      ...prev,
      {
        jobId: taskId,
        taskType: meta.taskType,
        artifactId: meta.artifactId,
        artifactTitle: meta.artifactTitle,
        targetTab: meta.targetTab,
        state: 'active',
        stage: meta.stage,
        baseMessage: meta.message,
        message: `${meta.message} (0s elapsed)`,
        current: 0,
        total: 0,
        percent: 8,
        startedAt,
        expectedMs: meta.expectedMs ?? 20_000,
      },
    ]);

    try {
      const result = await work(controller.signal);
      setClientTasks((prev) => prev.filter((t) => t.jobId !== taskId));
      if (controller.signal.aborted) {
        return undefined;
      }
      if (meta.successMessage) {
        notifyTaskResult('Synora AI Complete', meta.successMessage, 'success');
      }
      return result;
    } catch (err: any) {
      setClientTasks((prev) => prev.filter((t) => t.jobId !== taskId));
      if (controller.signal.aborted || err?.name === 'AbortError') {
        return undefined;
      }
      const detail = err?.message || 'Unexpected error. Ensure Ollama is running.';
      notifyTaskResult(
        meta.failTitle || `Synora ${meta.stage} Failed`,
        `${meta.artifactTitle}: ${detail}`,
        'error',
        { artifactId: meta.artifactId, taskType: meta.taskType },
      );
      return undefined;
    } finally {
      clientTaskControllersRef.current.delete(taskId);
    }
  };

  const handleCancelTask = async (task: any) => {
    if (!task?.jobId) return;
    const jobId = String(task.jobId);

    // Client-tracked task (Diagram, Summary, Insights, Discover, Create, Publish)
    if (jobId.startsWith('client-')) {
      const controller = clientTaskControllersRef.current.get(jobId);
      controller?.abort();
      clientTaskControllersRef.current.delete(jobId);
      setClientTasks((prev) => prev.filter((t) => t.jobId !== jobId));
      if (task.taskType === 'DIAGRAM') setIsGeneratingDiagram(false);
      if (task.taskType === 'SUMMARY') setIsGeneratingSummary(false);
      if (task.taskType === 'INSIGHTS') setIsGeneratingInsights(false);
      if (task.taskType === 'DISCOVER') setIsLoadingDiscover(false);
      showToast(`Cancelled ${task.stage || task.taskType}.`, 'info');
      return;
    }

    // Backend BullMQ job (Capture, Translate, Format, Reindex)
    if (cancellingTaskIds.has(jobId)) return;
    setCancellingTaskIds((prev) => new Set(prev).add(jobId));
    setActiveTasks((prev) =>
      prev.map((t) =>
        String(t.jobId) === jobId
          ? { ...t, stage: 'Cancelling', message: 'Stopping AI operation...' }
          : t,
      ),
    );
    try {
      const res = await fetchWithAuth(
        `${import.meta.env.VITE_API_URL || 'http://localhost:3001'}/capture/tasks/${encodeURIComponent(jobId)}/cancel`,
        { method: 'POST' },
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.message || 'Failed to cancel task');

      if (data.status === 'removed') {
        setActiveTasks((prev) => prev.filter((t) => String(t.jobId) !== jobId));
        if (task.taskType === 'TRANSLATE') setTranslationProgress(null);
        if (task.taskType === 'FORMAT') setFormatProgress(null);
        showToast(`Cancelled queued ${task.taskType.toLowerCase()} task.`, 'info');
      } else if (data.status === 'cancelling') {
        showToast('Stopping AI operation — it will halt shortly.', 'info');
      } else {
        showToast(data.message || 'Task is no longer running.', 'info');
      }
      await pollActiveTasks();
    } catch (err: any) {
      showToast(err?.message || 'Failed to cancel AI operation', 'error');
    } finally {
      setCancellingTaskIds((prev) => {
        const next = new Set(prev);
        next.delete(jobId);
        return next;
      });
    }
  };
  
  // Chat Sessions State
  const [chatSessions, setChatSessions] = useState<any[]>([]);
  const [editingSessionId, setEditingSessionId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState('');

  const fetchChatSessions = async () => {
    if (!token) return;
    try {
      const res = await fetchWithAuth(`${import.meta.env.VITE_API_URL || 'http://localhost:3001'}/chat/sessions`);
      if (res.ok) setChatSessions(await res.json());
    } catch (e) {
      console.error(e);
    }
  };

  useEffect(() => {
    if (activeTab === 'CHAT') {
      fetchChatSessions();
    }
  }, [activeTab, token]);

  const loadSession = async (id: string) => {
    try {
      const res = await fetchWithAuth(`${import.meta.env.VITE_API_URL || 'http://localhost:3001'}/chat/sessions/${id}`);
      if (res.ok) {
        const data = await res.json();
        setCurrentSessionId(data.id);
        const loadedHistory = data.messages.map((m: any) => ({
          role: m.role,
          content: m.content,
          sources: m.sources || [],
          agentLogs: m.agentLogs || []
        }));
        setChatHistory(loadedHistory.length ? loadedHistory : [{ role: 'assistant', content: "Hi! I'm Synora. Ask me anything about the links and notes you've captured in your private Knowledge Graph!" }]);
      }
    } catch (e) {
      showToast('Failed to load chat session', 'error');
    }
  };

  const renameSession = async (id: string, newTitle: string) => {
    if (!newTitle.trim()) {
      setEditingSessionId(null);
      return;
    }
    try {
      await fetchWithAuth(`${import.meta.env.VITE_API_URL || 'http://localhost:3001'}/chat/sessions/${id}/rename`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: newTitle })
      });
      fetchChatSessions();
    } catch (e) {
      showToast('Failed to rename session', 'error');
    } finally {
      setEditingSessionId(null);
    }
  };

  const deleteSession = async (id: string) => {
    try {
      await fetchWithAuth(`${import.meta.env.VITE_API_URL || 'http://localhost:3001'}/chat/sessions/${id}`, { method: 'DELETE' });
      if (currentSessionId === id) {
        setCurrentSessionId(null);
        setChatHistory([{ role: 'assistant', content: "Hi! I'm Synora. Ask me anything about the links and notes you've captured in your private Knowledge Graph!" }]);
      }
      fetchChatSessions();
    } catch (e) {
      showToast('Failed to delete session', 'error');
    }
  };
  
  const [knowledgeView, setKnowledgeView] = useState<'LIST' | 'GRAPH' | 'INSIGHTS'>('LIST');
  const [showWebSearches, setShowWebSearches] = useState(false);
  const [selectedNode, setSelectedNode] = useState<any>(null);
  const [graphSearchQuery, setGraphSearchQuery] = useState("");
  const [graphSearchSelectedIndex, setGraphSearchSelectedIndex] = useState(0);
  const [artifactDiagram, setArtifactDiagram] = useState<string | null>(null);
  const [isGeneratingDiagram, setIsGeneratingDiagram] = useState(false);
  const [selectedArtifact, setSelectedArtifact] = useState<Artifact | null>(null);
  
  // Smart Folders & Annotations State
  const [annotations, setAnnotations] = useState<any[]>([]);
  const [newAnnotation, setNewAnnotation] = useState('');

  // Publish State
  const [publishFormat, setPublishFormat] = useState<ContentFormat>('blog');
  const [publishStyle, setPublishStyle] = useState<WritingStyle>('conversational');
  const [publishSelectedTopics, setPublishSelectedTopics] = useState<Set<string>>(new Set());
  const [publishOutput, setPublishOutput] = useState('');
  const [isPublishing, setIsPublishing] = useState(false);
  const [publishCopied, setPublishCopied] = useState(false);

  const [activeRadialCategory, setActiveRadialCategory] = useState<{ id: string, title: string, items: RadialMenuItem[] } | null>(null);
  const [wikiSummary, setWikiSummary] = useState<string | null>(null);
  const [isFetchingWiki, setIsFetchingWiki] = useState(false);

  useEffect(() => {
    setWikiSummary(null);
  }, [selectedNode]);

  useEffect(() => {
    if (selectedArtifact && token) {
      fetch(`${import.meta.env.VITE_API_URL || 'http://localhost:3001'}/annotations/artifact/${selectedArtifact.id}`, {
        headers: { 'Authorization': `Bearer ${token}` }
      })
      .then(res => res.json())
      .then(data => setAnnotations(Array.isArray(data) ? data : []))
      .catch(console.error);
    } else {
      setAnnotations([]);
    }
  }, [selectedArtifact, token]);

  const fetchWiki = async (topic: string) => {
    setIsFetchingWiki(true);
    try {
      const res = await fetch(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(topic)}`);
      const data = await res.json();
      if (data.extract) {
        setWikiSummary(data.extract);
      } else {
        setWikiSummary("No article found for this concept on Wikipedia.");
      }
    } catch (e) {
      setWikiSummary("Failed to fetch article.");
    }
    setIsFetchingWiki(false);
  };

  const radialCategories = useMemo(() => {
    const cats: Record<string, RadialMenuItem[]> = {
      'Documents': artifacts.map(a => ({ id: a.id, label: a.title || a.sourceUrl || 'Document', color: '#10b981', data: { ...a, isArtifact: true } })),
      'Concepts': topics.map(t => ({ id: t.id, label: t.name, count: t.count, color: '#a855f7', data: { ...t, group: 'topics' } }))
    };
    
    entities.forEach(e => {
      const type = e.type || 'OTHER';
      if (!cats[type]) cats[type] = [];
      cats[type].push({ id: e.id, label: e.name, count: e.count, color: '#3b82f6', data: { ...e, group: 'entities' } });
    });

    return Object.entries(cats)
      .filter(([_, items]) => items.length > 0)
      .map(([title, items]) => ({
        id: title,
        title: title === 'Concepts' ? 'Concepts & Topics' : (title === 'Documents' ? 'Original Documents' : title.charAt(0) + title.slice(1).toLowerCase() + 's'),
        items: title === 'Documents' ? items : items.sort((a, b) => (b.count || 0) - (a.count || 0))
      }));
  }, [topics, entities, artifacts]);

  // Resize logic for Graph
  const graphContainerRef = useRef<HTMLDivElement>(null);
  const fgRef = useRef<any>(null);
  const [graphDimensions, setGraphDimensions] = useState({ width: 800, height: 600 });

  useEffect(() => {
    if (!graphContainerRef.current) return;
    const resizeObserver = new ResizeObserver(entries => {
      const rect = entries[0]?.contentRect;
      if (!rect) return;
      const nextW = Math.floor(rect.width);
      const nextH = Math.floor(rect.height);
      if (nextW <= 0 || nextH <= 0) return;
      setGraphDimensions(prev =>
        Math.abs(prev.width - nextW) < 2 && Math.abs(prev.height - nextH) < 2
          ? prev
          : { width: nextW, height: nextH },
      );
    });
    resizeObserver.observe(graphContainerRef.current);
    return () => resizeObserver.disconnect();
  }, [knowledgeView, activeTab, token]);

  // Phase 15: Knowledge State
  const [collections, setCollections] = useState<any[]>([]);
  const [insights, setInsights] = useState<any[]>([]);
  const [isGeneratingInsights, setIsGeneratingInsights] = useState(false);
  const [selectedCollectionId, setSelectedCollectionId] = useState<string | null>(null);
  const [showNewCollectionModal, setShowNewCollectionModal] = useState(false);
  const [newCollectionName, setNewCollectionName] = useState('');
  const [showAddToCollectionModal, setShowAddToCollectionModal] = useState<{artifactId: string} | null>(null);
  const [showCollections, setShowCollections] = useState(true);


  // Chat State
  const [chatQuery, setChatQuery] = useState('');
  const [isChatting, setIsChatting] = useState(false);
  const [forceWebSearch, setForceWebSearch] = useState(false);
  const [chatHistory, setChatHistory] = useState<ChatMessage[]>([{
    role: 'assistant',
    content: "Hi! I'm Synora. Ask me anything about the links and notes you've captured in your private Knowledge Graph!"
  }]);
  const [currentSessionId, setCurrentSessionId] = useState<string | null>(null);
  const chatEndRef = useRef<HTMLDivElement>(null);

  // Voice State
  const [isListening, setIsListening] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [isVoiceEnabled, setIsVoiceEnabled] = useState(false);
  const recognitionRef = useRef<any>(null);
  const synthRef = useRef<SpeechSynthesis | null>(null);

  // Learn State
  const [flashcards, setFlashcards] = useState<any[]>([]);
  const [currentCardIndex, setCurrentCardIndex] = useState(0);
  const [isFlipped, setIsFlipped] = useState(false);
  const [isLoadingLearn, setIsLoadingLearn] = useState(false);

  // Discover State
  const [recommendations, setRecommendations] = useState<any[]>([]);
  const [tasteProfile, setTasteProfile] = useState<string | null>(null);
  const [isLoadingDiscover, setIsLoadingDiscover] = useState(false);
  const [isGeneratingCustom, setIsGeneratingCustom] = useState(false);
  const [customTopic, setCustomTopic] = useState('');
  const [nestedRecommendations, setNestedRecommendations] = useState<Record<string, any[]>>({});
  const [exploringId, setExploringId] = useState<string | null>(null);
  const [divingId, setDivingId] = useState<string | null>(null);

  // Create Studio State
  const [draftText, setDraftText] = useState("");
  const [draftTitle, setDraftTitle] = useState("");
  const [activeDraftId, setActiveDraftId] = useState<string | null>(null);
  const [coverData, setCoverData] = useState<any>(null);
  const [isGeneratingCover, setIsGeneratingCover] = useState(false);
  const [draftContext, setDraftContext] = useState<any[]>([]);
  const [isGeneratingParagraph, setIsGeneratingParagraph] = useState(false);
  const [isProofreading, setIsProofreading] = useState(false);
  const [isSavingDraft, setIsSavingDraft] = useState(false);
  const [suggestedParagraph, setSuggestedParagraph] = useState<string>("");
  const [revisionPrompt, setRevisionPrompt] = useState<string>("");
  const [isRevising, setIsRevising] = useState(false);
  const draftTimeoutRef = useRef<any>(null);
  const [modelConfig, setModelConfig] = useState(localStorage.getItem('synora_model') || 'auto');

  useEffect(() => {
    localStorage.setItem('synora_model', modelConfig);
  }, [modelConfig]);

  const refreshKnowledgeSilent = async () => {
    if (!token) return;
    try {
      const [artifactsRes, graphRes, topicsRes, entitiesRes] = await Promise.all([
        fetchWithAuth(`${import.meta.env.VITE_API_URL || 'http://localhost:3001'}/knowledge/artifacts`),
        fetchWithAuth(`${import.meta.env.VITE_API_URL || 'http://localhost:3001'}/knowledge/graph`),
        fetchWithAuth(`${import.meta.env.VITE_API_URL || 'http://localhost:3001'}/knowledge/topics`),
        fetchWithAuth(`${import.meta.env.VITE_API_URL || 'http://localhost:3001'}/knowledge/entities`),
      ]);
      if (artifactsRes.ok) {
        const freshArtifacts = await artifactsRes.json();
        setArtifacts(freshArtifacts);
        setSelectedArtifact((prev: any) => {
          if (!prev) return prev;
          const match = freshArtifacts.find((a: any) => a.id === prev.id);
          return match ? { ...prev, ...match } : prev;
        });
      }
      if (graphRes.ok) {
        const nextGraph = await graphRes.json();
        setGraphData((prev: any) => {
          const prevSig = `${(prev?.nodes || []).map((n: any) => `${n.id}:${n.degree ?? 0}`).join(',')}|${(prev?.links || []).length}`;
          const nextSig = `${(nextGraph?.nodes || []).map((n: any) => `${n.id}:${n.degree ?? 0}`).join(',')}|${(nextGraph?.links || []).length}`;
          return prevSig === nextSig ? prev : nextGraph;
        });
      }
      if (topicsRes.ok) setTopics(await topicsRes.json());
      if (entitiesRes.ok) setEntities(await entitiesRes.json());
    } catch {
      // Silent refresh should not disrupt UI
    }
  };

  const pollActiveTasks = async () => {
    if (!token) return;
    try {
      const res = await fetchWithAuth(`${import.meta.env.VITE_API_URL || 'http://localhost:3001'}/capture/tasks/active`);
      if (!res.ok) return;
      const data = await res.json();
      const activeList = Array.isArray(data?.active) ? data.active : [];
      const recentList = Array.isArray(data?.recent) ? data.recent : [];

      setActiveTasks(activeList);

      // Sync selected artifact modal button progress if active
      if (selectedArtifact) {
        const tTask = activeList.find((t: any) => t.artifactId === selectedArtifact.id && t.taskType === 'TRANSLATE');
        const fTask = activeList.find((t: any) => t.artifactId === selectedArtifact.id && t.taskType === 'FORMAT');
        setTranslationProgress(tTask && tTask.total > 0 ? { current: tTask.current, total: tTask.total } : null);
        setFormatProgress(fTask && fTask.total > 0 ? { current: fTask.current, total: fTask.total } : null);
      }

      let shouldRefreshKnowledge = false;
      for (const task of recentList) {
        if (task.state === 'cancelled') {
          const cancelId = `job-cancel-${task.jobId}`;
          if (notifiedTaskIdsRef.current.has(cancelId)) continue;
          notifiedTaskIdsRef.current.add(cancelId);
          shouldRefreshKnowledge = true;
          if ((task.finishedOn ?? Date.now()) >= sessionMountedAtRef.current - 5000) {
            showToast(`Cancelled: ${task.artifactTitle}`, 'info');
          }
          continue;
        }

        if (task.state === 'failed') {
          const errorId = `job-err-${task.jobId}`;
          if (dismissedErrorIdsRef.current.has(errorId) || notifiedTaskIdsRef.current.has(errorId)) {
            continue;
          }
          notifiedTaskIdsRef.current.add(errorId);
          shouldRefreshKnowledge = true;
          notifyTaskResult(
            `Synora ${task.taskType} Failed`,
            `${task.artifactTitle}: ${task.failedReason || task.message}`,
            'error',
            {
              id: errorId,
              artifactId: task.artifactId,
              taskType: task.taskType,
              timestamp: task.finishedOn,
            },
          );
          continue;
        }

        if (notifiedTaskIdsRef.current.has(task.jobId)) continue;
        if ((task.finishedOn ?? 0) < sessionMountedAtRef.current - 5000) {
          notifiedTaskIdsRef.current.add(task.jobId);
          continue;
        }
        notifiedTaskIdsRef.current.add(task.jobId);
        shouldRefreshKnowledge = true;

        if (task.state === 'completed') {
          if (task.taskType !== 'REINDEX') {
            const label =
              task.taskType === 'TRANSLATE'
                ? 'English translation finished'
                : task.taskType === 'FORMAT'
                  ? 'Document formatting finished'
                  : 'Knowledge capture complete';
            notifyTaskResult('Synora AI Complete', `${label}: ${task.artifactTitle}`, 'success');
          }
        }
      }

      if (shouldRefreshKnowledge) {
        await refreshKnowledgeSilent();
      }
    } catch {
      // Ignore transient polling failures
    }
  };

  useEffect(() => {
    if (token && activeTab === 'KNOWLEDGE') fetchKnowledge();
    if (token && activeTab === 'LEARN') fetchLearn();
    if (token && activeTab === 'DISCOVER') fetchDiscover();
    if (token && activeTab === 'PUBLISH') fetchKnowledge();
  }, [activeTab, token]);

  useEffect(() => {
    if (!token) return;
    pollActiveTasks();
  }, [token]);

  useEffect(() => {
    if (!token) return;
    const hasPendingArtifact = artifacts.some((a: any) => a.status === 'pending' || a.status === 'processing');
    if (activeTasks.length === 0 && !hasPendingArtifact) return;

    const timer = setInterval(() => {
      pollActiveTasks();
      if (hasPendingArtifact) {
        refreshKnowledgeSilent();
      }
    }, 1500);

    return () => clearInterval(timer);
  }, [token, activeTasks.length, artifacts, selectedArtifact?.id]);

  useEffect(() => {
    if (token) {
      fetchWithAuth(`${import.meta.env.VITE_API_URL || 'http://localhost:3001'}/auth/profile`)
        .then(res => res.json())
        .then(data => setUserPreferences(data.preferences || ''))
        .catch(err => console.error('Failed to fetch profile', err));
    }
  }, [token]);

  useEffect(() => {
    if (activeTab !== 'CREATE' || !token) return;
    
    if (draftTimeoutRef.current) clearTimeout(draftTimeoutRef.current);
    
    draftTimeoutRef.current = setTimeout(async () => {
      if (draftText.trim().length < 20) {
        setDraftContext([]);
        return;
      }
      try {
        const res = await fetchWithAuth(`${import.meta.env.VITE_API_URL || 'http://localhost:3001'}/create/context`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ draft: draftText })
        });
        const data = await res.json();
        setDraftContext(data.context || []);
      } catch (e) {
        console.error(e);
      }
    }, 1500);
    
    return () => clearTimeout(draftTimeoutRef.current);
  }, [draftText, activeTab, token]);


  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (confirmDialog && confirmDialog.isOpen) {
          setConfirmDialog(null);
        } else if (selectedArtifact) {
          setSelectedArtifact(null);
          setArtifactDiagram(null);
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [confirmDialog, selectedArtifact]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [chatHistory]);

  useEffect(() => {
    // Initialize Speech Synthesis
    if ('speechSynthesis' in window) {
      synthRef.current = window.speechSynthesis;
    }

    // Initialize Speech Recognition
    const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (SpeechRecognition) {
      const recognition = new SpeechRecognition();
      recognition.continuous = false;
      recognition.interimResults = true;
      recognition.lang = 'en-US';

      recognition.onstart = () => setIsListening(true);
      recognition.onend = () => setIsListening(false);
      recognition.onerror = (e: any) => {
        console.error('Speech recognition error', e.error);
        setIsListening(false);
        if (e.error === 'not-allowed') {
          showToast('Microphone access denied. Please allow it in your browser settings.', 'error');
        } else if (e.error === 'no-speech') {
          // ignore or show toast
        } else {
          showToast(`Speech recognition error: ${e.error}`, 'error');
        }
      };
      
      recognition.onresult = (e: any) => {
        let interimTranscript = '';
        for (let i = e.resultIndex; i < e.results.length; i++) {
          const transcript = e.results[i][0].transcript;
          if (e.results[i].isFinal) {
            setInputValue(prev => prev + transcript + ' ');
            setChatQuery(prev => prev + transcript + ' ');
          } else {
            interimTranscript += transcript;
          }
        }
      };

      recognitionRef.current = recognition;
    }
  }, []);

  const toggleListening = () => {
    if (!recognitionRef.current) {
      showToast('Speech recognition is not supported in this browser. Please use Chrome or Edge.', 'error');
      return;
    }
    
    if (isListening) {
      recognitionRef.current.stop();
    } else {
      if (isSpeaking && synthRef.current) {
        synthRef.current.cancel();
        setIsSpeaking(false);
      }
      try {
        recognitionRef.current.start();
      } catch (err: any) {
        console.error(err);
        showToast('Could not start microphone.', 'error');
      }
    }
  };

  const stopSpeaking = () => {
    if (synthRef.current) {
      synthRef.current.cancel();
      setIsSpeaking(false);
    }
  };

  const speakText = (text: string) => {
    if (!synthRef.current) return;
    
    synthRef.current.cancel();
    
    // Clean text: remove URLs, brackets, formatting
    const cleanText = text.replace(/\[.*?\]\s*\(.*?\)/g, '').replace(/https?:\/\/[^\s]+/g, '').replace(/[#*`]/g, '');
    
    const utterance = new SpeechSynthesisUtterance(cleanText);
    utterance.rate = 1.05;
    utterance.onstart = () => setIsSpeaking(true);
    utterance.onend = () => setIsSpeaking(false);
    utterance.onerror = () => setIsSpeaking(false);
    
    synthRef.current.speak(utterance);
  };

  const fetchWithAuth = async (url: string, options: any = {}) => {
    const headers = {
      ...options.headers,
      'Authorization': `Bearer ${token}`
    };
    const res = await fetch(url, { ...options, headers });
    if (res.status === 401) {
      handleLogout();
      throw new Error('Unauthorized');
    }
    return res;
  };

  const handleAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsAuthenticating(true);
    setAuthError('');

    try {
      const endpoint = authMode === 'LOGIN' ? '/auth/login' : '/auth/register';
      const res = await fetch(`${import.meta.env.VITE_API_URL || 'http://localhost:3001'}${endpoint}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password })
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'Authentication failed');

      localStorage.setItem('synora_token', data.access_token);
      setToken(data.access_token);
      setEmail('');
      setPassword('');
    } catch (err: any) {
      setAuthError(err.message);
    } finally {
      setIsAuthenticating(false);
    }
  };

  const handleLogout = () => {
    localStorage.removeItem('synora_token');
    setToken(null);
    setTopics([]);
    setEntities([]);
    setGraphData({ nodes: [], links: [] });
  };

  const fetchKnowledge = async () => {
    setIsLoadingKnowledge(true);
    try {
      const [topicsRes, entitiesRes, graphRes, artifactsRes, collectionsRes, insightsRes] = await Promise.all([
        fetchWithAuth(`${import.meta.env.VITE_API_URL || 'http://localhost:3001'}/knowledge/topics`),
        fetchWithAuth(`${import.meta.env.VITE_API_URL || 'http://localhost:3001'}/knowledge/entities`),
        fetchWithAuth(`${import.meta.env.VITE_API_URL || 'http://localhost:3001'}/knowledge/graph`),
        fetchWithAuth(`${import.meta.env.VITE_API_URL || 'http://localhost:3001'}/knowledge/artifacts`),
        fetchWithAuth(`${import.meta.env.VITE_API_URL || 'http://localhost:3001'}/knowledge/collections`),
        fetchWithAuth(`${import.meta.env.VITE_API_URL || 'http://localhost:3001'}/knowledge/insights`)
      ]);
      const topicsData = await topicsRes.json();
      const entitiesData = await entitiesRes.json();
      const graphDataJson = await graphRes.json();
      const artifactsData = await artifactsRes.json();
      const collectionsData = await collectionsRes.json();
      const insightsData = await insightsRes.json();

      setTopics(topicsRes.ok ? topicsData : []);
      setEntities(entitiesRes.ok ? entitiesData : []);
      setGraphData(graphRes.ok ? graphDataJson : { nodes: [], links: [] });
      setArtifacts(artifactsRes.ok ? artifactsData : []);
      setCollections(collectionsRes.ok ? collectionsData : []);
      setInsights(insightsRes.ok ? insightsData : []);
      
      if (!topicsRes.ok) console.error("Topics Error:", topicsData);
      if (!entitiesRes.ok) console.error("Entities Error:", entitiesData);
      if (!graphRes.ok) console.error("Graph Error:", graphDataJson);
      if (!artifactsRes.ok) console.error("Artifacts Error:", artifactsData);
    } catch (err: any) {
      console.error("Failed to fetch knowledge graph", err);
    } finally {
      setIsLoadingKnowledge(false);
    }
  };

  const fetchLearn = async () => {
    setIsLoadingLearn(true);
    try {
      const res = await fetchWithAuth(`${import.meta.env.VITE_API_URL || 'http://localhost:3001'}/learn/due`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'Failed to fetch flashcards');
      setFlashcards(data);
      setCurrentCardIndex(0);
      setIsFlipped(false);
    } catch (err) {
      console.error(err);
    } finally {
      setIsLoadingLearn(false);
    }
  };

  const fetchDiscover = async () => {
    setIsLoadingDiscover(true);
    await runTrackedTask(
      {
        taskType: 'DISCOVER',
        artifactTitle: 'Discovery Feed & Taste Profile',
        targetTab: 'DISCOVER',
        stage: 'Discovering',
        message: 'Loading tailored recommendations',
        expectedMs: 25_000,
      },
      async () => {
        const [feedRes, profileRes] = await Promise.all([
          fetchWithAuth(`${import.meta.env.VITE_API_URL || 'http://localhost:3001'}/discovery/feed`),
          fetchWithAuth(`${import.meta.env.VITE_API_URL || 'http://localhost:3001'}/discovery/taste-profile`),
        ]);
        if (!feedRes.ok) throw new Error('Failed to load discovery feed');
        setRecommendations(await feedRes.json());
        if (profileRes.ok) setTasteProfile((await profileRes.json()).profile);
      },
    );
    setIsLoadingDiscover(false);
  };

  const handleLoadMore = async () => {
    setIsLoadingDiscover(true);
    await runTrackedTask(
      {
        taskType: 'DISCOVER',
        artifactTitle: 'Fresh Recommendations',
        targetTab: 'DISCOVER',
        stage: 'Discovering',
        message: 'Generating new concept ideas from your graph',
        expectedMs: 25_000,
        successMessage: 'Fresh Discovery recommendations ready!',
      },
      async () => {
        const res = await fetchWithAuth(`${import.meta.env.VITE_API_URL || 'http://localhost:3001'}/discovery/generate-more`, { method: 'POST' });
        if (!res.ok) throw new Error('Failed to generate more recommendations');
        const data = await res.json();
        setRecommendations(prev => [...prev, ...data]);
      },
    );
    setIsLoadingDiscover(false);
  };

  const handleCustomTopic = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customTopic.trim() || isGeneratingCustom) return;
    const topicLabel = customTopic.trim();
    setIsGeneratingCustom(true);
    await runTrackedTask(
      {
        taskType: 'DISCOVER',
        artifactTitle: topicLabel,
        targetTab: 'DISCOVER',
        stage: 'Exploring',
        message: 'Searching web & queuing concept',
        expectedMs: 12_000,
        successMessage: `Queued "${topicLabel}" for AI analysis!`,
      },
      async () => {
        const res = await fetchWithAuth(`${import.meta.env.VITE_API_URL || 'http://localhost:3001'}/discovery/custom`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ topic: topicLabel }),
        });
        if (!res.ok) throw new Error('Failed to generate custom topic');
        setCustomTopic('');
        pollActiveTasks();
      },
    );
    setIsGeneratingCustom(false);
  };

  const runDocumentTransform = async (
    artifactId: string,
    endpoint: 'translate' | 'format',
    setLoading: (loading: boolean) => void,
    setProgress: (progress: { current: number; total: number } | null) => void,
    startMsg: string,
    failMsg: string,
  ) => {
    setLoading(true);
    setProgress(null);
    requestDesktopNotifications();
    showToast(startMsg, "info");
    try {
      const res = await fetchWithAuth(
        `${import.meta.env.VITE_API_URL || 'http://localhost:3001'}/capture/${artifactId}/${endpoint}?async=true`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ model: modelConfig }),
        },
      );
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.message || failMsg);
      }

      const queued = await res.json();
      const targetArtifact = artifacts.find((a: any) => a.id === artifactId) || selectedArtifact;
      setActiveTasks((prev) => {
        if (prev.some((t: any) => t.jobId === queued.jobId)) return prev;
        return [
          ...prev,
          {
            jobId: queued.jobId,
            taskType: queued.taskType || (endpoint === 'translate' ? 'TRANSLATE' : 'FORMAT'),
            artifactId,
            artifactTitle: targetArtifact?.title || targetArtifact?.sourceUrl || 'Document',
            state: 'active',
            stage: 'Queued',
            message: queued.message || startMsg,
            current: 0,
            total: 0,
            percent: 2,
          },
        ];
      });
      await pollActiveTasks();
    } catch (err: any) {
      console.error(err);
      showToast(err?.message || `${failMsg} Ensure Ollama and Redis are running.`, "error", 5000);
    } finally {
      setLoading(false);
    }
  };

  const handleTranslate = async (artifactId: string) => {
    await runDocumentTransform(
      artifactId,
      'translate',
      setIsTranslating,
      setTranslationProgress,
      "Translation queued! Tracking live progress across sections...",
      "Failed to start translation.",
    );
  };

  const handleFormat = async (artifactId: string) => {
    await runDocumentTransform(
      artifactId,
      'format',
      setIsFormatting,
      setFormatProgress,
      "Formatting queued! Tracking live progress across sections...",
      "Failed to start formatting.",
    );
  };

  const handleGenerateSummary = async (artifactId: string) => {
    const target = artifacts.find((a: any) => a.id === artifactId) || selectedArtifact;
    const title = target?.title || target?.sourceUrl || 'Document';
    setIsGeneratingSummary(true);
    await runTrackedTask(
      {
        taskType: 'SUMMARY',
        artifactId,
        artifactTitle: title,
        targetTab: 'KNOWLEDGE',
        stage: 'Summarizing',
        message: 'Generating concise AI summary',
        expectedMs: 15_000,
        successMessage: `Summary generated for "${title}"!`,
      },
      async (signal) => {
        const res = await fetchWithAuth(`${import.meta.env.VITE_API_URL || 'http://localhost:3001'}/capture/${artifactId}/summary`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ model: modelConfig }),
          signal,
        });
        if (!res.ok) {
          const err = await res.json().catch(() => ({}));
          throw new Error(err.message || 'Summary generation failed');
        }
        const updatedArtifact = await res.json();
        setSelectedArtifact(prev => prev ? { ...prev, ...updatedArtifact } : updatedArtifact);
        setArtifacts(prev => prev.map(a => a.id === artifactId ? { ...a, ...updatedArtifact } : a));
      },
    );
    setIsGeneratingSummary(false);
  };

  const handleExplore = async (id: string) => {
    const rec = recommendations.find((r: any) => r.id === id);
    const title = rec?.title || 'Recommendation';
    setExploringId(id);
    await runTrackedTask(
      {
        taskType: 'DISCOVER',
        artifactTitle: title,
        targetTab: 'DISCOVER',
        stage: 'Fetching Source',
        message: 'Searching web & queuing article for analysis',
        expectedMs: 12_000,
        successMessage: `Queued "${title}"! Watch live indexing progress.`,
      },
      async () => {
        const res = await fetchWithAuth(`${import.meta.env.VITE_API_URL || 'http://localhost:3001'}/discovery/${id}/explore`, { method: 'POST' });
        if (!res.ok) throw new Error('Failed to explore recommendation');
        setRecommendations(prev => prev.filter(r => r.id !== id));
        pollActiveTasks();
      },
    );
    setExploringId(null);
  };

  const handleDiveDeeper = async (id: string) => {
    const rec = recommendations.find((r: any) => r.id === id);
    const title = rec?.title || 'Concept';
    setDivingId(id);
    await runTrackedTask(
      {
        taskType: 'DISCOVER',
        artifactTitle: title,
        targetTab: 'DISCOVER',
        stage: 'Diving Deeper',
        message: 'Discovering deeper sub-concepts with AI',
        expectedMs: 25_000,
        successMessage: `Generated deeper concepts for "${title}"!`,
      },
      async () => {
        const res = await fetchWithAuth(`${import.meta.env.VITE_API_URL || 'http://localhost:3001'}/discovery/${id}/dive-deeper`, { method: 'POST' });
        if (!res.ok) throw new Error('Failed to dive deeper');
        const data = await res.json();
        setNestedRecommendations(prev => ({
          ...prev,
          [id]: data,
        }));
      },
    );
    setDivingId(null);
  };

  const handleReview = async (score: number) => {
    const card = flashcards[currentCardIndex];
    if (!card) return;

    try {
      await fetchWithAuth(`${import.meta.env.VITE_API_URL || 'http://localhost:3001'}/learn/review/${card.id}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ score })
      });
      
      if (currentCardIndex < flashcards.length - 1) {
        setCurrentCardIndex(prev => prev + 1);
        setIsFlipped(false);
      } else {
        fetchLearn();
      }
    } catch (err) {
      console.error(err);
    }
  };

  const handleCaptureSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (inputType === 'FILE' && !selectedFile) return;
    if (inputType !== 'FILE' && !inputValue.trim()) return;

    setIsSubmitting(true);
    setStatus('idle');
    setArtifactId(null);

    try {
      let response;
      if (inputType === 'FILE') {
        const formData = new FormData();
        formData.append('file', selectedFile as File);
        
        response = await fetchWithAuth(`${import.meta.env.VITE_API_URL || 'http://localhost:3001'}/capture/upload`, {
          method: 'POST',
          body: formData,
        });
      } else {
        response = await fetchWithAuth(`${import.meta.env.VITE_API_URL || 'http://localhost:3001'}/capture`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            type: inputType === 'VOICE' ? 'TEXT' : inputType,
            [inputType === 'URL' ? 'sourceUrl' : 'content']: inputValue,
            model: modelConfig
          }),
        });
      }

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        throw new Error(errorData.message || 'Failed to submit capture');
      }

      const data = await response.json();
      setArtifactId(data.artifactId);
      setStatus('success');
      requestDesktopNotifications();
      showToast('Queued for AI analysis! Watch live progress below.', 'success');
      setInputValue('');
      refreshKnowledgeSilent();
      pollActiveTasks();
    } catch (err: any) {
      console.error(err);
      setStatus('error');
      showToast(err.message || 'Failed to submit capture', 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleChatSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!chatQuery.trim() || isChatting) return;

    const userMessage = chatQuery;
    setChatQuery('');
    setChatHistory(prev => [...prev, { role: 'user', content: userMessage }]);
    setIsChatting(true);
    
    // Add empty assistant message placeholder
    setChatHistory(prev => [...prev, { role: 'assistant', content: '', sources: [], agentLogs: [] }]);

    try {
      const response = await fetchWithAuth(`${import.meta.env.VITE_API_URL || 'http://localhost:3001'}/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: userMessage, history: chatHistory, forceWebSearch, model: modelConfig, sessionId: currentSessionId }),
      });

      if (!response.ok) throw new Error('Failed to fetch chat response');
      if (!response.body) throw new Error('Streaming not supported');

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let assistantText = '';
      let sseBuffer = '';

      const processChatBlock = (msg: string) => {
        const dataLines = msg
          .split(/\r?\n/)
          .filter(line => line.startsWith('data:'))
          .map(line => line.slice(5).trimStart());
        if (dataLines.length === 0) return;

        try {
          const data = JSON.parse(dataLines.join('\n'));
          if (data.type === 'session_info') {
            setCurrentSessionId(prev => {
              if (prev !== data.sessionId) {
                fetchChatSessions();
              }
              return data.sessionId;
            });
          } else if (data.type === 'log') {
            setChatHistory(prev => {
              const newHistory = [...prev];
              const lastMsg = newHistory[newHistory.length - 1];
              const existingLogs = [...(lastMsg.agentLogs || [])];

              // If a 'done' log arrives for the same action as a 'pending' log,
              // update the existing entry in-place instead of appending a duplicate.
              if (data.log.status === 'done') {
                const pendingIdx = existingLogs.findLastIndex(
                  (l: any) => l.action === data.log.action && l.status === 'pending'
                );
                if (pendingIdx !== -1) {
                  existingLogs[pendingIdx] = data.log;
                  newHistory[newHistory.length - 1] = { ...lastMsg, agentLogs: existingLogs };
                  return newHistory;
                }
              }

              // Otherwise append as a new entry
              newHistory[newHistory.length - 1] = { ...lastMsg, agentLogs: [...existingLogs, data.log] };
              return newHistory;
            });
          } else if (data.type === 'metadata') {
            setChatHistory(prev => {
              const newHistory = [...prev];
              const lastMsg = newHistory[newHistory.length - 1];
              newHistory[newHistory.length - 1] = { ...lastMsg, sources: data.sources || [] };
              return newHistory;
            });
          } else if (data.type === 'text') {
            assistantText += data.text;
            setChatHistory(prev => {
              const newHistory = [...prev];
              newHistory[newHistory.length - 1] = { ...newHistory[newHistory.length - 1], content: assistantText };
              return newHistory;
            });
          }
        } catch {}
      };

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        sseBuffer += decoder.decode(value, { stream: true });
        const messages = sseBuffer.split(/\r?\n\r?\n/);
        sseBuffer = messages.pop() ?? '';

        for (const msg of messages) {
          if (msg.trim()) processChatBlock(msg);
        }
      }
      if (sseBuffer.trim()) {
        processChatBlock(sseBuffer);
      }
      
      // Auto-speak response if enabled
      if (isVoiceEnabled) {
        speakText(assistantText);
      }
      
    } catch (err) {
      console.error(err);
      setChatHistory(prev => {
        const newHistory = [...prev];
        newHistory[newHistory.length - 1] = { 
          role: 'assistant', 
          content: "Oops! Something went wrong trying to connect to Synora. Ensure Ollama is running." 
        };
        return newHistory;
      });
    } finally {
      setIsChatting(false);
    }
  };

  const handleGenerateParagraph = async () => {
    if (!draftText.trim() || isGeneratingParagraph) return;
    setIsGeneratingParagraph(true);
    try {
      const res = await fetchWithAuth(`${import.meta.env.VITE_API_URL || 'http://localhost:3001'}/create/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ draft: draftText, context: draftContext, model: modelConfig })
      });
      const data = await res.json();
      if (data.nextParagraph) {
        setSuggestedParagraph(data.nextParagraph);
      }
    } catch (error) {
      console.error("Error generating paragraph:", error);
    } finally {
      setIsGeneratingParagraph(false);
    }
  };

  const handleProofread = async () => {
    if (!draftText.trim() || isProofreading) return;
    setIsProofreading(true);
    try {
      const res = await fetchWithAuth(`${import.meta.env.VITE_API_URL || 'http://localhost:3001'}/create/proofread`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ draft: draftText, model: modelConfig })
      });
      const data = await res.json();
      if (data.proofreadText) {
        setDraftText(data.proofreadText);
      }
    } catch (error) {
      console.error("Error proofreading document:", error);
    } finally {
      setIsProofreading(false);
    }
  };

  const handleSaveDraft = async () => {
    if (!draftText.trim()) return;
    setIsSavingDraft(true);

    try {
      const url = activeDraftId 
        ? `${import.meta.env.VITE_API_URL || 'http://localhost:3001'}/capture/${activeDraftId}`
        : `${import.meta.env.VITE_API_URL || 'http://localhost:3001'}/capture`;
      
      const method = activeDraftId ? 'PUT' : 'POST';

      const res = await fetchWithAuth(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ 
          title: draftTitle || 'Untitled Note', 
          content: draftText,
          type: 'TEXT'
        })
      });
      if (res.ok) {
        const data = await res.json();
        if (data.artifactId) {
          setActiveDraftId(data.artifactId);
        }
        
        // Find or create "Drafts" collection
        let draftsCollection = collections.find(c => c.name === 'Drafts');
        if (!draftsCollection) {
          const cRes = await fetchWithAuth(`${import.meta.env.VITE_API_URL || 'http://localhost:3001'}/knowledge/collections`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name: 'Drafts' })
          });
          if (cRes.ok) draftsCollection = await cRes.json();
        }

        // Add to Drafts collection
        if (draftsCollection) {
          try {
            await fetchWithAuth(`${import.meta.env.VITE_API_URL || 'http://localhost:3001'}/knowledge/artifacts/${data.artifactId}/collections`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ collectionId: draftsCollection.id })
            });
          } catch (e) {
            console.error('Failed to link draft to Drafts collection:', e);
          }
        }

        // Add to active collection if one is selected and it's not Drafts
        if (selectedCollectionId && selectedCollectionId !== draftsCollection?.id) {
          try {
            await fetchWithAuth(`${import.meta.env.VITE_API_URL || 'http://localhost:3001'}/knowledge/artifacts/${data.artifactId}/collections`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ collectionId: selectedCollectionId })
            });
          } catch (e) {
            console.error('Failed to link draft to collection:', e);
          }
        }

        showToast('Saved to Knowledge Graph', 'success');
        fetchKnowledge();
      } else {
        showToast('Failed to save draft', 'error');
      }
    } catch (error: any) {
      console.error('Error saving draft:', error);
      showToast(`Error saving draft: ${error?.message || String(error)}`, 'error');
    } finally {
      setIsSavingDraft(false);
    }
  };

  const handleGenerateCover = async () => {
    if (!draftText.trim() || isGeneratingCover) return;
    setIsGeneratingCover(true);
    try {
      const response = await fetch(`${import.meta.env.VITE_API_URL || 'http://localhost:3001'}/visuals/cover-theme`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
        body: JSON.stringify({ title: 'My Article', content: draftText })
      });
      const data = await response.json();
      setCoverData(data);
    } catch (error) {
      console.error("Error generating cover:", error);
    } finally {
      setIsGeneratingCover(false);
    }
  };

  const handleApprove = () => {
    setDraftText(prev => {
      // If it's an empty editor, just set the paragraph
      if (!prev || prev === '<p></p>') {
        return `<p>${suggestedParagraph}</p>`;
      }
      
      let joiner = ' ';
      if (/^[.,;!?]/.test(suggestedParagraph)) {
        joiner = '';
      }
      
      // If the draft ends with a paragraph tag, inject the new text inside it
      // so that it flows continuously instead of starting a new block.
      const trimmed = prev.trim();
      if (trimmed.endsWith('</p>')) {
        let base = trimmed.slice(0, -4);
        if (joiner === '') base = base.trimEnd();
        return base + joiner + suggestedParagraph + '</p>';
      }
      
      let base = prev;
      if (joiner === '') base = base.trimEnd();
      return base + joiner + suggestedParagraph;
    });
    setSuggestedParagraph("");
    setRevisionPrompt("");
  };

  const handleReject = () => {
    setSuggestedParagraph("");
    setRevisionPrompt("");
  };

  const handleRewrite = async () => {
    if (!suggestedParagraph.trim() || !revisionPrompt.trim() || isRevising) return;
    setIsRevising(true);
    try {
      const res = await fetchWithAuth(`${import.meta.env.VITE_API_URL || 'http://localhost:3001'}/create/rewrite`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ draft: draftText, suggestedParagraph, instructions: revisionPrompt, context: draftContext, model: modelConfig })
      });
      const data = await res.json();
      if (data.nextParagraph) {
        setSuggestedParagraph(data.nextParagraph);
      }
    } catch (e) {
      console.error(e);
    } finally {
      setIsRevising(false);
    }
  };

  // Custom node paint for the force graph
  const renderNode = (node: any, ctx: any, globalScale: number) => {
    const label = node.name;
    const fontSize = 14 / globalScale;
    ctx.font = `600 ${fontSize}px Inter, sans-serif`;
    const textWidth = ctx.measureText(label).width;
    const bckgDimensions = [textWidth, fontSize].map(n => n + fontSize * 0.8);

    ctx.fillStyle = 'rgba(15, 23, 42, 0.9)';
    ctx.beginPath();
    ctx.roundRect(
      node.x - bckgDimensions[0] / 2, 
      node.y - bckgDimensions[1] / 2, 
      bckgDimensions[0], 
      bckgDimensions[1], 
      5 / globalScale 
    );
    ctx.fill();

    ctx.lineWidth = 1.5 / globalScale;
    if (node.group === 'artifact') ctx.strokeStyle = '#10b981';
    else if (node.group === 'topic') ctx.strokeStyle = '#8b5cf6';
    else ctx.strokeStyle = '#3b82f6';
    
    if (selectedNode && selectedNode.id === node.id) {
      ctx.lineWidth = 3 / globalScale;
      ctx.strokeStyle = '#f59e0b';
    }
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#ffffff';
    ctx.fillText(label, node.x, node.y);
  };

  if (!token) {
    return (
      <div className="min-h-screen flex items-center justify-center relative overflow-hidden p-4">
        <div className="fixed top-[-10%] left-[-10%] w-[50%] h-[50%] bg-synora-accent/20 rounded-full blur-[120px] pointer-events-none" />
        <div className="fixed bottom-[-10%] right-[-10%] w-[40%] h-[40%] bg-blue-500/10 rounded-full blur-[100px] pointer-events-none" />
        
        <div className="glass-panel w-full max-w-md p-8 relative z-10 animate-fade-in shadow-2xl border-synora-border/50">
          <div className="flex justify-center mb-6">
            <div className="p-3 bg-synora-surface rounded-2xl border border-synora-border shadow-lg">
              <Sparkles className="w-10 h-10 text-synora-accent" />
            </div>
          </div>
          
          <h2 className="text-3xl font-bold text-center mb-2">Synora Engine</h2>
          <p className="text-synora-text-secondary text-center mb-8">Your private knowledge operating system</p>

          {authError && (
            <div className="bg-red-500/10 border border-red-500/20 text-red-400 p-3 rounded-lg mb-6 text-sm text-center">
              {authError}
            </div>
          )}

          <form onSubmit={handleAuth} className="space-y-4">
            <div>
              <label className="block text-sm font-medium text-synora-text-secondary mb-1">Email</label>
              <input 
                type="email" 
                value={email} 
                onChange={e => setEmail(e.target.value)} 
                className="glass-input w-full bg-synora-bg/50" 
                placeholder="you@example.com"
                required 
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-synora-text-secondary mb-1">Password</label>
              <input 
                type="password" 
                value={password} 
                onChange={e => setPassword(e.target.value)} 
                className="glass-input w-full bg-synora-bg/50" 
                placeholder="••••••••"
                required 
              />
            </div>
            
            <button 
              type="submit" 
              disabled={isAuthenticating} 
              className="btn-primary w-full mt-6 py-3 flex justify-center items-center gap-2"
            >
              {isAuthenticating ? <Loader2 className="w-5 h-5 animate-spin" /> : <Key className="w-5 h-5" />}
              {authMode === 'LOGIN' ? 'Access Knowledge Graph' : 'Create Account'}
            </button>
          </form>

          <p className="text-center mt-6 text-sm text-synora-text-secondary">
            {authMode === 'LOGIN' ? "Don't have an account?" : "Already have an account?"}{' '}
            <button 
              onClick={() => {
                setAuthMode(authMode === 'LOGIN' ? 'REGISTER' : 'LOGIN');
                setAuthError('');
              }} 
              className="text-synora-accent hover:underline font-medium"
            >
              {authMode === 'LOGIN' ? 'Sign up' : 'Log in'}
            </button>
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="h-screen w-full flex flex-col items-center p-3 md:p-4 lg:p-5 print:p-0 relative overflow-hidden bg-synora-bg">
      
      {/* Persistent Error Stack — remains visible until manually dismissed */}
      {persistentErrors.length > 0 && (
        <div className="fixed top-4 left-4 z-[220] w-[min(92vw,30rem)] max-h-[60vh] overflow-y-auto custom-scrollbar flex flex-col gap-2">
          {persistentErrors.length > 1 && (
            <div className="flex justify-end">
              <button
                onClick={clearAllPersistentErrors}
                className="text-[11px] font-semibold px-2.5 py-1 rounded-full bg-red-950/90 border border-red-500/40 text-red-300 hover:bg-red-900/90 transition-colors"
              >
                Clear all ({persistentErrors.length})
              </button>
            </div>
          )}
          {persistentErrors.map((err) => (
            <div
              key={err.id}
              role="alert"
              className="bg-red-950/95 backdrop-blur-xl border border-red-500/50 shadow-2xl rounded-xl p-3.5 text-red-100 flex flex-col gap-2 select-text"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <X className="w-4 h-4 text-red-400 shrink-0" />
                  <span className="text-xs font-bold uppercase tracking-wider text-red-300 truncate">
                    {err.title}
                  </span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="text-[10px] text-red-300/70">
                    {new Date(err.timestamp).toLocaleTimeString()}
                  </span>
                  <button
                    onClick={() => dismissPersistentError(err.id)}
                    aria-label="Dismiss error"
                    title="Dismiss error"
                    className="p-1 rounded-md text-red-300 hover:text-white hover:bg-red-500/30 transition-colors"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
              <p className="text-xs leading-relaxed text-red-100/95 whitespace-pre-wrap break-words">
                {err.message}
              </p>
              {err.artifactId && (
                <div className="flex justify-end">
                  <button
                    onClick={() => {
                      const art = artifacts.find((a: any) => a.id === err.artifactId);
                      if (art) {
                        setSelectedArtifact(art);
                        setActiveTab('KNOWLEDGE');
                      }
                    }}
                    className="text-[11px] font-semibold px-2.5 py-1 rounded-md bg-red-500/20 hover:bg-red-500/30 text-red-200 border border-red-400/30 transition-colors"
                  >
                    Open Document
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Global Toast Notification (Info / Success) */}
      {toast && (
        <div className={`fixed ${persistentErrors.length > 0 ? 'bottom-5 left-4' : 'top-4 left-4'} z-[200] px-4 py-2 rounded-full shadow-lg border backdrop-blur-md flex items-center gap-2 animate-fade-in max-w-md ${
          toast.type === 'success' ? 'bg-emerald-500/10 border-emerald-500/20 text-emerald-400' :
          'bg-synora-surface/90 border-synora-border text-white'
        }`}>
          {toast.type === 'success' && <CheckCircle className="w-4 h-4 shrink-0" />}
          {toast.type === 'info' && <MessageCircle className="w-4 h-4 text-synora-accent shrink-0" />}
          <span className="text-sm font-medium break-words">{toast.message}</span>
          <button
            onClick={() => setToast(null)}
            aria-label="Close notification"
            className="ml-1 p-0.5 rounded-full hover:bg-white/10 transition-colors shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Global Active AI Tasks Progress Panel (BullMQ + Client AI Actions) */}
      {allActiveTasks.length > 0 && (
        <div className="fixed bottom-5 right-5 z-[190] w-80 md:w-96 flex flex-col gap-2 pointer-events-auto">
          {allActiveTasks.map((task: any) => (
            <div
              key={task.jobId}
              onClick={() => {
                if (task.artifactId) {
                  const art = artifacts.find((a: any) => a.id === task.artifactId);
                  if (art) {
                    setSelectedArtifact(art);
                    setActiveTab('KNOWLEDGE');
                    return;
                  }
                }
                if (task.targetTab) {
                  setActiveTab(task.targetTab);
                }
              }}
              className="bg-synora-surface/95 backdrop-blur-xl border border-synora-accent/40 shadow-2xl rounded-xl p-3.5 cursor-pointer hover:border-synora-accent transition-all"
            >
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <span className="text-[11px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-synora-accent/15 text-synora-accent border border-synora-accent/30 flex items-center gap-1.5">
                  <Loader2 className="w-3 h-3 animate-spin" />
                  {task.stage || task.taskType}
                </span>
                <div className="flex items-center gap-2">
                  <span className="text-xs font-bold text-white tabular-nums">{task.percent ?? 0}%</span>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      handleCancelTask(task);
                    }}
                    disabled={cancellingTaskIds.has(String(task.jobId)) || task.stage === 'Cancelling'}
                    className="px-1.5 py-0.5 rounded-md text-[10px] font-semibold bg-red-500/10 text-red-300 border border-red-500/25 hover:bg-red-500/25 hover:text-red-200 transition-colors flex items-center gap-1 disabled:opacity-50"
                    title="Cancel this AI operation"
                  >
                    <X className="w-3 h-3" />
                    {task.stage === 'Cancelling' ? 'Stopping' : 'Cancel'}
                  </button>
                </div>
              </div>
              <p className="text-xs font-semibold text-white truncate" title={task.artifactTitle}>
                {task.artifactTitle}
              </p>
              <p className="text-[11px] text-synora-text-secondary mt-0.5 truncate">
                {task.message}
              </p>
              <div className="w-full h-1.5 bg-synora-bg rounded-full overflow-hidden mt-2">
                <div
                  className="h-full bg-synora-accent transition-all duration-300 rounded-full"
                  style={{ width: `${Math.max(4, Math.min(100, task.percent ?? 5))}%` }}
                />
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Global Confirm Modal */}
      {confirmDialog && confirmDialog.isOpen && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-[300] flex items-center justify-center animate-fade-in p-4">
          <div className="bg-synora-surface border border-synora-border shadow-2xl rounded-2xl p-6 w-full max-w-md">
            <h3 className="text-xl font-bold text-white mb-2">{confirmDialog.title}</h3>
            <p className="text-synora-text-secondary mb-6 leading-relaxed">{confirmDialog.message}</p>
            <div className="flex justify-end gap-3">
              <button 
                onClick={() => setConfirmDialog(null)}
                className="px-4 py-2 text-sm font-medium text-synora-text-secondary hover:text-white transition-colors"
              >
                Cancel
              </button>
              <button 
                onClick={() => {
                  confirmDialog.onConfirm();
                  setConfirmDialog(null);
                }}
                className="px-4 py-2 text-sm font-medium bg-red-500/10 text-red-400 border border-red-500/20 hover:bg-red-500/20 rounded-lg transition-colors"
              >
                Delete
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Slow-drifting ambient aurora glow orbs */}
      <div className="floating-orb fixed top-[-14%] left-[-6%] w-[420px] h-[420px] bg-indigo-500/20 rounded-full blur-[120px] pointer-events-none" />
      <div className="floating-orb-delayed fixed bottom-[-12%] right-[-5%] w-[400px] h-[400px] bg-emerald-500/12 rounded-full blur-[130px] pointer-events-none" />
      <div className="floating-orb fixed top-[35%] right-[18%] w-[280px] h-[280px] bg-violet-500/12 rounded-full blur-[110px] pointer-events-none" />

      <div className="w-full max-w-[1460px] z-10 flex flex-col h-full min-h-0 gap-4">

        {/* Floating Curved Pill Island Navbar */}
        <header className="w-full shrink-0 print:hidden flex items-center justify-between gap-3 px-1 pt-0.5">
          {/* Left Floating Brand Pill */}
          <div className="glass-island rounded-full px-3.5 py-2 flex items-center gap-2.5 shrink-0">
            <div className="w-7 h-7 rounded-full bg-gradient-to-br from-indigo-500 to-violet-500 flex items-center justify-center shadow-lg shadow-indigo-500/40 shrink-0">
              <Sparkles className="w-3.5 h-3.5 text-white" />
            </div>
            <span className="text-sm font-bold tracking-tight text-white pr-1">Synora</span>
          </div>

          {/* Center Floating Navigation Dock */}
          <nav className="glass-island rounded-full p-1.5 flex items-center gap-1 overflow-x-auto custom-scrollbar min-w-0">
            {(['CAPTURE', 'KNOWLEDGE', 'LEARN', 'CHAT', 'DISCOVER', 'CREATE', 'PUBLISH'] as Tab[]).map((tab) => {
              const active = activeTab === tab;
              return (
                <button
                  key={tab}
                  onClick={() => {
                    setActiveTab(tab);
                    setSelectedArtifact(null);
                    setArtifactDiagram(null);
                    if (tab !== 'CREATE') {
                      setActiveDraftId(null);
                      setDraftText('');
                      setDraftTitle('');
                    }
                  }}
                  className={`flex items-center justify-center gap-1.5 py-1.5 px-3.5 rounded-full text-xs font-medium whitespace-nowrap transition-all duration-300 ${
                    active
                      ? 'bg-gradient-to-r from-indigo-500 to-violet-500 text-white shadow-lg shadow-indigo-500/35'
                      : 'text-synora-text-secondary hover:text-white hover:bg-white/6'
                  }`}
                >
                  {tab === 'CAPTURE' && <Link className="w-3.5 h-3.5 shrink-0" />}
                  {tab === 'KNOWLEDGE' && <BrainCircuit className="w-3.5 h-3.5 shrink-0" />}
                  {tab === 'LEARN' && <GraduationCap className="w-3.5 h-3.5 shrink-0" />}
                  {tab === 'CHAT' && <MessageSquare className="w-3.5 h-3.5 shrink-0" />}
                  {tab === 'DISCOVER' && <Compass className="w-3.5 h-3.5 shrink-0" />}
                  {tab === 'CREATE' && <FileText className="w-3.5 h-3.5 shrink-0" />}
                  {tab === 'PUBLISH' && <Rss className="w-3.5 h-3.5 shrink-0" />}
                  <span>{tab.charAt(0) + tab.slice(1).toLowerCase()}</span>
                </button>
              );
            })}
          </nav>

          {/* Right Floating Action Pills */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={() => setIsSettingsOpen(true)}
              className="glass-island w-10 h-10 rounded-full flex items-center justify-center text-synora-text-secondary hover:text-white hover:scale-105 transition-all"
              title="Settings"
            >
              <Settings className="w-4 h-4" />
            </button>
            <button
              onClick={handleLogout}
              className="glass-island h-10 px-4 rounded-full flex items-center gap-1.5 text-xs font-medium text-synora-text-secondary hover:text-white hover:scale-[1.03] transition-all"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="hidden md:inline">Logout</span>
            </button>
          </div>
        </header>

        {/* Dynamic Workspace Area */}
        <main className="w-full flex-1 overflow-hidden flex flex-col min-h-0">
          
          {/* CAPTURE TAB */}
          {activeTab === 'CAPTURE' && (
            <CaptureTab
              inputType={inputType}
              setInputType={setInputType}
              inputValue={inputValue}
              setInputValue={setInputValue}
              selectedFile={selectedFile}
              setSelectedFile={setSelectedFile}
              isSubmitting={isSubmitting}
              status={status}
              artifactId={artifactId}
              handleCaptureSubmit={handleCaptureSubmit}
              isListening={isListening}
              toggleListening={toggleListening}
              recentArtifacts={artifacts.slice(0, 5)}
              onOpenArtifact={(art: any) => {
                setSelectedArtifact(art);
                setKnowledgeView('LIST');
                setActiveTab('KNOWLEDGE');
              }}
              onGoToKnowledge={() => {
                setSelectedArtifact(null);
                setKnowledgeView('LIST');
                setActiveTab('KNOWLEDGE');
              }}
            />
          )}

          {/* KNOWLEDGE TAB */}
{activeTab === 'KNOWLEDGE' && (
<KnowledgeTab
  activeRadialCategory={activeRadialCategory}
  activeTab={activeTab}
  annotations={annotations}
  artifactDiagram={artifactDiagram}
  artifacts={artifacts}
  collections={collections}
  editingTitleId={editingTitleId}
  editingTitleValue={editingTitleValue}
  fetchKnowledge={fetchKnowledge}
  fetchWiki={fetchWiki}
  fetchWithAuth={fetchWithAuth}
  graphContainerRef={graphContainerRef}
  graphData={graphData}
  graphDimensions={graphDimensions}
  graphSearchQuery={graphSearchQuery}
  graphSearchSelectedIndex={graphSearchSelectedIndex}
  handleFormat={handleFormat}
  handleGenerateSummary={handleGenerateSummary}
  handleTranslate={handleTranslate}
  insights={insights}
  isFetchingWiki={isFetchingWiki}
  isFormatting={isFormatting}
  formatProgress={formatProgress}
  isGeneratingDiagram={isGeneratingDiagram}
  isGeneratingInsights={isGeneratingInsights}
  isGeneratingSummary={isGeneratingSummary}
  isLoadingKnowledge={isLoadingKnowledge}
  isTranslating={isTranslating}
  translationProgress={translationProgress}
  activeTasks={allActiveTasks}
  cancellingTaskIds={cancellingTaskIds}
  onCancelTask={handleCancelTask}
  persistentErrors={persistentErrors}
  onDismissError={dismissPersistentError}
  runTrackedTask={runTrackedTask}
  knowledgeView={knowledgeView}
  newAnnotation={newAnnotation}
  radialCategories={radialCategories}
  renameArtifact={renameArtifact}
  selectedArtifact={selectedArtifact}
  selectedCollectionId={selectedCollectionId}
  selectedNode={selectedNode}
  setActiveDraftId={setActiveDraftId}
  setActiveRadialCategory={setActiveRadialCategory}
  setActiveTab={setActiveTab}
  setAnnotations={setAnnotations}
  setArtifactDiagram={setArtifactDiagram}
  setArtifacts={setArtifacts}
  setChatQuery={setChatQuery}
  setConfirmDialog={setConfirmDialog}
  setDraftText={setDraftText}
  setDraftTitle={setDraftTitle}
  setEditingTitleId={setEditingTitleId}
  setEditingTitleValue={setEditingTitleValue}
  setGraphSearchQuery={setGraphSearchQuery}
  setGraphSearchSelectedIndex={setGraphSearchSelectedIndex}
  setInsights={setInsights}
  setIsGeneratingDiagram={setIsGeneratingDiagram}
  setIsGeneratingInsights={setIsGeneratingInsights}
  setKnowledgeView={setKnowledgeView}
  setNewAnnotation={setNewAnnotation}
  setSelectedArtifact={setSelectedArtifact}
  setSelectedCollectionId={setSelectedCollectionId}
  setSelectedNode={setSelectedNode}
  setShowAddToCollectionModal={setShowAddToCollectionModal}
  setShowCollections={setShowCollections}
  setShowNewCollectionModal={setShowNewCollectionModal}
  setShowWebSearches={setShowWebSearches}
  showCollections={showCollections}
  showToast={showToast}
  showWebSearches={showWebSearches}
  token={token}
  wikiSummary={wikiSummary}
/>
)}

          {/* LEARN TAB */}
{activeTab === 'LEARN' && (
<LearnTab
  activeTab={activeTab}
  currentCardIndex={currentCardIndex}
  flashcards={flashcards}
  handleReview={handleReview}
  isFlipped={isFlipped}
  isLoadingLearn={isLoadingLearn}
  setIsFlipped={setIsFlipped}
/>
)}

          {/* CHAT TAB (RAG) */}
{activeTab === 'CHAT' && (
<ChatTab
  activeTab={activeTab}
  chatEndRef={chatEndRef}
  chatHistory={chatHistory}
  chatQuery={chatQuery}
  chatSessions={chatSessions}
  currentSessionId={currentSessionId}
  deleteSession={deleteSession}
  editingSessionId={editingSessionId}
  editingTitle={editingTitle}
  forceWebSearch={forceWebSearch}
  handleChatSubmit={handleChatSubmit}
  isChatting={isChatting}
  isListening={isListening}
  isSpeaking={isSpeaking}
  isVoiceEnabled={isVoiceEnabled}
  loadSession={loadSession}
  renameSession={renameSession}
  setChatHistory={setChatHistory}
  setChatQuery={setChatQuery}
  setCurrentSessionId={setCurrentSessionId}
  setEditingSessionId={setEditingSessionId}
  setEditingTitle={setEditingTitle}
  setForceWebSearch={setForceWebSearch}
  setIsVoiceEnabled={setIsVoiceEnabled}
  stopSpeaking={stopSpeaking}
  toggleListening={toggleListening}
/>
)}

          {/* DISCOVER TAB */}
{activeTab === 'DISCOVER' && (
<DiscoverTab
  activeTab={activeTab}
  customTopic={customTopic}
  divingId={divingId}
  exploringId={exploringId}
  fetchDiscover={fetchDiscover}
  handleCustomTopic={handleCustomTopic}
  handleDiveDeeper={handleDiveDeeper}
  handleExplore={handleExplore}
  handleLoadMore={handleLoadMore}
  isGeneratingCustom={isGeneratingCustom}
  isLoadingDiscover={isLoadingDiscover}
  nestedRecommendations={nestedRecommendations}
  recommendations={recommendations}
  setCustomTopic={setCustomTopic}
  tasteProfile={tasteProfile}
/>
)}

          {/* CREATE TAB */}
{activeTab === 'CREATE' && (
<CreateTab
  activeTab={activeTab}
  coverData={coverData}
  draftContext={draftContext}
  draftText={draftText}
  draftTitle={draftTitle}
  handleApprove={handleApprove}
  handleGenerateCover={handleGenerateCover}
  handleGenerateParagraph={handleGenerateParagraph}
  handleProofread={handleProofread}
  handleReject={handleReject}
  handleRewrite={handleRewrite}
  handleSaveDraft={handleSaveDraft}
  isGeneratingCover={isGeneratingCover}
  isGeneratingParagraph={isGeneratingParagraph}
  isProofreading={isProofreading}
  isRevising={isRevising}
  isSavingDraft={isSavingDraft}
  revisionPrompt={revisionPrompt}
  setCoverData={setCoverData}
  setDraftText={setDraftText}
  setDraftTitle={setDraftTitle}
  setRevisionPrompt={setRevisionPrompt}
  setSuggestedParagraph={setSuggestedParagraph}
  suggestedParagraph={suggestedParagraph}
/>
)}

          {/* SETTINGS MODAL */}
<SettingsModal
  fetchWithAuth={fetchWithAuth}
  handleLogout={handleLogout}
  isSavingPreferences={isSavingPreferences}
  isSettingsOpen={isSettingsOpen}
  modelConfig={modelConfig}
  setIsSavingPreferences={setIsSavingPreferences}
  setIsSettingsOpen={setIsSettingsOpen}
  setModelConfig={setModelConfig}
  setUserPreferences={setUserPreferences}
  userPreferences={userPreferences}
/>

      {/* PUBLISH TAB */}
      {/* PUBLISH TAB */}
{activeTab === 'PUBLISH' && (
<PublishTab
  fetchWithAuth={fetchWithAuth}
  isPublishing={isPublishing}
  publishCopied={publishCopied}
  publishFormat={publishFormat}
  publishOutput={publishOutput}
  publishSelectedTopics={publishSelectedTopics}
  publishStyle={publishStyle}
  setIsPublishing={setIsPublishing}
  setPublishCopied={setPublishCopied}
  setPublishFormat={setPublishFormat}
  setPublishOutput={setPublishOutput}
  setPublishSelectedTopics={setPublishSelectedTopics}
  setPublishStyle={setPublishStyle}
  topics={topics}
  runTrackedTask={runTrackedTask}
/>
)}
        </main>
      </div>
      
      {/* Modals */}
      {showNewCollectionModal && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center animate-fade-in p-4">
          <div className="bg-synora-surface border border-synora-border rounded-xl p-6 w-full max-w-md shadow-2xl">
            <div className="flex justify-between items-center mb-6">
              <h3 className="text-xl font-bold flex items-center gap-2 text-white">
                <Layers className="w-5 h-5 text-synora-accent" /> New Collection
              </h3>
              <button onClick={() => setShowNewCollectionModal(false)} className="text-synora-text-secondary hover:text-white transition-colors">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-synora-text-secondary mb-1">Collection Name</label>
                <input 
                  autoFocus
                  type="text" 
                  value={newCollectionName}
                  onChange={e => setNewCollectionName(e.target.value)}
                  className="w-full bg-synora-bg border border-synora-border rounded-lg px-4 py-3 text-white focus:outline-none focus:border-synora-accent transition-colors"
                  placeholder="e.g. Machine Learning"
                  onKeyDown={async e => {
                    if (e.key === 'Enter' && newCollectionName.trim()) {
                      const res = await fetchWithAuth(`${import.meta.env.VITE_API_URL || 'http://localhost:3001'}/knowledge/collections`, {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ name: newCollectionName.trim() })
                      });
                      if (res.ok) {
                        fetchKnowledge();
                        setShowNewCollectionModal(false);
                        setNewCollectionName('');
                      }
                    }
                  }}
                />
              </div>
              <div className="flex justify-end gap-3 mt-6">
                <button 
                  onClick={() => setShowNewCollectionModal(false)}
                  className="px-4 py-2 rounded-lg font-medium text-synora-text-secondary hover:text-white hover:bg-synora-bg transition-colors"
                >
                  Cancel
                </button>
                <button 
                  disabled={!newCollectionName.trim()}
                  onClick={async () => {
                    const res = await fetchWithAuth(`${import.meta.env.VITE_API_URL || 'http://localhost:3001'}/knowledge/collections`, {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({ name: newCollectionName.trim() })
                    });
                    if (res.ok) {
                      fetchKnowledge();
                      setShowNewCollectionModal(false);
                      setNewCollectionName('');
                    }
                  }}
                  className="px-4 py-2 bg-synora-accent text-white rounded-lg font-bold hover:bg-emerald-400 transition-colors disabled:opacity-50"
                >
                  Create Collection
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {showAddToCollectionModal && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center animate-fade-in p-4">
          <div className="bg-synora-surface border border-synora-border rounded-xl p-6 w-full max-w-md shadow-2xl">
            <div className="flex justify-between items-center mb-6">
              <h3 className="text-xl font-bold flex items-center gap-2 text-white">
                <Plus className="w-5 h-5 text-synora-accent" /> Add to Collection
              </h3>
              <button onClick={() => setShowAddToCollectionModal(null)} className="text-synora-text-secondary hover:text-white transition-colors">
                <X className="w-5 h-5" />
              </button>
            </div>
            
            {collections.length === 0 ? (
              <div className="text-center py-6">
                <p className="text-synora-text-secondary mb-4">You don't have any collections yet.</p>
                <button 
                  onClick={() => {
                    setShowAddToCollectionModal(null);
                    setShowNewCollectionModal(true);
                  }}
                  className="px-4 py-2 bg-synora-bg border border-synora-border text-white rounded-lg hover:border-synora-accent transition-colors"
                >
                  Create your first collection
                </button>
              </div>
            ) : (
              <div className="space-y-2 max-h-[300px] overflow-y-auto pr-2 custom-scrollbar">
                {collections.map(col => (
                  <button
                    key={col.id}
                    onClick={async () => {
                      await fetchWithAuth(`${import.meta.env.VITE_API_URL || 'http://localhost:3001'}/knowledge/artifacts/${showAddToCollectionModal.artifactId}/collections`, {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ collectionId: col.id })
                      });
                      fetchKnowledge();
                      setShowAddToCollectionModal(null);
                    }}
                    className="w-full flex items-center justify-between p-3 bg-synora-bg border border-synora-border rounded-lg hover:border-synora-accent hover:bg-synora-accent/5 transition-all text-left group"
                  >
                    <span className="font-medium text-white group-hover:text-synora-accent transition-colors">{col.name}</span>
                    <span className="text-xs text-synora-text-secondary bg-synora-surface px-2 py-1 rounded-full">{col.artifacts?.length || 0} items</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}



    </div>
  );
}

export default function AppWrapper() {
  return (
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  );
}




