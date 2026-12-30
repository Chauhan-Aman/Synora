// @ts-nocheck
import React, { useState, useEffect, useRef, useMemo } from 'react';
import { BrainCircuit, CheckCircle, Compass, FileText, FolderPlus, GraduationCap, Key, Layers, Link, Loader2, LogOut, MessageSquare, Plus, Rss, Settings, Sparkles, X, Copy, Trash2, Edit3, Type, Box, Mic, MicOff, Search, Network, List as ListIcon, Workflow, Hash, Volume2, VolumeX, Send, Image as ImageIcon, Briefcase, MessageCircle, Mail, CheckSquare, Square, Download, Printer, Globe, Wand2, Save, ExternalLink, PanelRight, ArrowUp, Clock } from 'lucide-react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Prism as SyntaxHighlighter } from 'react-syntax-highlighter';
import BrainTreeMap from '../BrainTreeMap';
import { RadialMenu, type RadialMenuItem } from '../RadialMenu';
import { DiagramViewer } from '../DiagramViewer';
import { CodeBlock } from '../CodeBlock';

export interface KnowledgeTabProps {
  activeRadialCategory: any;
  activeTab: any;
  annotations: any;
  artifactDiagram: any;
  artifacts: any;
  collections: any;
  editingTitleId: any;
  editingTitleValue: any;
  fetchKnowledge: any;
  fetchWiki: any;
  fetchWithAuth: any;
  graphContainerRef: any;
  graphData: any;
  graphDimensions: any;
  graphSearchQuery: any;
  graphSearchSelectedIndex: any;
  handleFormat: any;
  handleGenerateSummary: any;
  handleTranslate: any;
  insights: any;
  isFetchingWiki: any;
  isFormatting: any;
  formatProgress?: { current: number; total: number } | null;
  isGeneratingDiagram: any;
  isGeneratingInsights: any;
  isGeneratingSummary: any;
  isLoadingKnowledge: any;
  isTranslating: any;
  translationProgress?: { current: number; total: number } | null;
  activeTasks?: any[];
  cancellingTaskIds?: Set<string>;
  onCancelTask?: (task: any) => void;
  persistentErrors?: Array<{ id: string; title: string; message: string; artifactId?: string; taskType?: string; timestamp: number }>;
  onDismissError?: (id: string) => void;
  runTrackedTask?: any;
  knowledgeView: any;
  newAnnotation: any;
  radialCategories: any;
  renameArtifact: any;
  selectedArtifact: any;
  selectedCollectionId: any;
  selectedNode: any;
  setActiveDraftId: any;
  setActiveRadialCategory: any;
  setActiveTab: any;
  setAnnotations: any;
  setArtifactDiagram: any;
  setArtifacts: any;
  setChatQuery: any;
  setConfirmDialog: any;
  setDraftText: any;
  setDraftTitle: any;
  setEditingTitleId: any;
  setEditingTitleValue: any;
  setGraphSearchQuery: any;
  setGraphSearchSelectedIndex: any;
  setInsights: any;
  setIsGeneratingDiagram: any;
  setIsGeneratingInsights: any;
  setKnowledgeView: any;
  setNewAnnotation: any;
  setSelectedArtifact: any;
  setSelectedCollectionId: any;
  setSelectedNode: any;
  setShowAddToCollectionModal: any;
  setShowCollections: any;
  setShowNewCollectionModal: any;
  setShowWebSearches: any;
  showCollections: any;
  showToast: any;
  showWebSearches: any;
  token: any;
  wikiSummary: any;
}

export const KnowledgeTab: React.FC<KnowledgeTabProps> = ({
  activeRadialCategory, activeTab, activeTasks, annotations, artifactDiagram, artifacts, cancellingTaskIds, collections, editingTitleId, editingTitleValue, fetchKnowledge, fetchWiki, fetchWithAuth, formatProgress, graphContainerRef, graphData, graphDimensions, graphSearchQuery, graphSearchSelectedIndex, handleFormat, handleGenerateSummary, handleTranslate, insights, isFetchingWiki, isFormatting, isGeneratingDiagram, isGeneratingInsights, isGeneratingSummary, isLoadingKnowledge, isTranslating, knowledgeView, newAnnotation, onCancelTask, onDismissError, persistentErrors, radialCategories, renameArtifact, runTrackedTask, selectedArtifact, selectedCollectionId, selectedNode, setActiveDraftId, setActiveRadialCategory, setActiveTab, setAnnotations, setArtifactDiagram, setArtifacts, setChatQuery, setConfirmDialog, setDraftText, setDraftTitle, setEditingTitleId, setEditingTitleValue, setGraphSearchQuery, setGraphSearchSelectedIndex, setInsights, setIsGeneratingDiagram, setIsGeneratingInsights, setKnowledgeView, setNewAnnotation, setSelectedArtifact, setSelectedCollectionId, setSelectedNode, setShowAddToCollectionModal, setShowCollections, setShowNewCollectionModal, setShowWebSearches, showCollections, showToast, showWebSearches, token, translationProgress, wikiSummary
}) => {
  const [copiedArtifactId, setCopiedArtifactId] = useState<string | null>(null);
  const [graphSharedOnly, setGraphSharedOnly] = useState(false);
  const [graphShowArtifacts, setGraphShowArtifacts] = useState(true);
  const [graphShowTopics, setGraphShowTopics] = useState(true);
  const [graphShowEntities, setGraphShowEntities] = useState(true);
  const [graphShowSemantic, setGraphShowSemantic] = useState(true);
  const [isCleaningGraph, setIsCleaningGraph] = useState(false);
  const [listSearchQuery, setListSearchQuery] = useState('');
  const [listTypeFilter, setListTypeFilter] = useState<'ALL' | 'URL' | 'PDF' | 'TEXT' | 'IMAGE' | 'WEB_SEARCH'>('ALL');
  const [insightTypeFilter, setInsightTypeFilter] = useState<'ALL' | 'GAP' | 'CONFLICT' | 'EVOLUTION'>('ALL');
  const [readerFontSize, setReaderFontSize] = useState<'sm' | 'base' | 'lg'>('base');
  const [readerFontFamily, setReaderFontFamily] = useState<'sans' | 'serif'>('sans');
  const [readerWide, setReaderWide] = useState(false);
  const [showReaderSidebar, setShowReaderSidebar] = useState(true);
  const [readerScrollPct, setReaderScrollPct] = useState(0);
  const [collectionToDelete, setCollectionToDelete] = useState<any | null>(null);
  const [isDeletingCollection, setIsDeletingCollection] = useState(false);
  const readerScrollRef = useRef<HTMLDivElement>(null);

  const handleDeleteCollection = async (deleteArtifacts: boolean) => {
    if (!collectionToDelete || isDeletingCollection) return;
    setIsDeletingCollection(true);
    try {
      const res = await fetchWithAuth(
        `${import.meta.env.VITE_API_URL || 'http://localhost:3001'}/knowledge/collections/${encodeURIComponent(collectionToDelete.id)}?deleteArtifacts=${deleteArtifacts ? 'true' : 'false'}`,
        { method: 'DELETE' },
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.message || 'Failed to delete collection');

      if (selectedCollectionId === collectionToDelete.id) {
        setSelectedCollectionId(null);
      }
      if (deleteArtifacts && selectedArtifact?.collections?.some((c: any) => c.id === collectionToDelete.id)) {
        setSelectedArtifact(null);
        setArtifactDiagram(null);
      }
      setCollectionToDelete(null);
      await fetchKnowledge();
      showToast(
        deleteArtifacts
          ? `Deleted "${data.name}" and ${data.deletedArtifacts ?? 0} document${data.deletedArtifacts === 1 ? '' : 's'}.`
          : `Deleted collection "${data.name}" (documents kept).`,
        'success',
      );
    } catch (err: any) {
      showToast(err?.message || 'Failed to delete collection', 'error');
    } finally {
      setIsDeletingCollection(false);
    }
  };

  useEffect(() => {
    setReaderScrollPct(0);
    if (readerScrollRef.current) readerScrollRef.current.scrollTop = 0;
  }, [selectedArtifact?.id]);

  const slugifyHeading = (raw: string) =>
    raw
      .toLowerCase()
      .replace(/[^a-z0-9\s-]/g, '')
      .trim()
      .replace(/\s+/g, '-')
      .slice(0, 64);

  const readerStats = useMemo(() => {
    const content = selectedArtifact?.content || '';
    const words = content.trim() ? content.trim().split(/\s+/).length : 0;
    const readMinutes = words > 0 ? Math.max(1, Math.round(words / 220)) : 0;
    const toc: Array<{ level: number; text: string; id: string }> = [];
    if (content) {
      const lines = content.split(/\r?\n/);
      let inCodeFence = false;
      for (const line of lines) {
        if (line.trim().startsWith('```')) {
          inCodeFence = !inCodeFence;
          continue;
        }
        if (inCodeFence) continue;
        const m = /^(#{1,3})\s+(.+?)\s*$/.exec(line);
        if (m) {
          const text = m[2].replace(/[*_`~]/g, '').trim();
          const id = slugifyHeading(text);
          if (text && id) toc.push({ level: m[1].length, text, id });
        }
      }
    }
    return { words, readMinutes, toc: toc.slice(0, 30) };
  }, [selectedArtifact?.content]);

  const rawGraphNodes = useMemo(
    () => (Array.isArray(graphData?.nodes) ? graphData.nodes : []),
    [graphData],
  );
  const rawGraphLinks = useMemo(
    () => (Array.isArray(graphData?.links) ? graphData.links : []),
    [graphData],
  );
  const orphanTotal =
    (graphData?.meta?.orphanTopics ?? 0) + (graphData?.meta?.orphanEntities ?? 0);

  const filteredGraphData = useMemo(() => {
    const nodes = rawGraphNodes.filter((n: any) => {
      if (n.group === 'artifact') return graphShowArtifacts;
      if (n.group === 'topic') {
        return graphShowTopics && (!graphSharedOnly || (n.degree ?? 0) >= 2);
      }
      if (n.group === 'entity') {
        return graphShowEntities && (!graphSharedOnly || (n.degree ?? 0) >= 2);
      }
      return true;
    });
    const visibleIds = new Set(nodes.map((n: any) => n.id));
    const links = rawGraphLinks.filter((l: any) => {
      const s = typeof l.source === 'string' ? l.source : l.source?.id;
      const t = typeof l.target === 'string' ? l.target : l.target?.id;
      if (!visibleIds.has(s) || !visibleIds.has(t)) return false;
      if (l.kind === 'semantic' && !graphShowSemantic) return false;
      return true;
    });
    return { nodes, links, meta: graphData?.meta };
  }, [
    rawGraphNodes,
    rawGraphLinks,
    graphData?.meta,
    graphSharedOnly,
    graphShowArtifacts,
    graphShowTopics,
    graphShowEntities,
    graphShowSemantic,
  ]);

  const hiddenBySharedFilter = useMemo(() => {
    if (!graphSharedOnly) return 0;
    return rawGraphNodes.filter(
      (n: any) =>
        (n.group === 'topic' || n.group === 'entity') && (n.degree ?? 0) < 2,
    ).length;
  }, [rawGraphNodes, graphSharedOnly]);

  const relatedSemanticDocs = useMemo(() => {
    if (!selectedNode || selectedNode.group !== 'artifact') return [];
    const nodeById = new Map(rawGraphNodes.map((n: any) => [n.id, n]));
    return rawGraphLinks
      .filter((l: any) => l.kind === 'semantic')
      .map((l: any) => {
        const s = typeof l.source === 'string' ? l.source : l.source?.id;
        const t = typeof l.target === 'string' ? l.target : l.target?.id;
        if (s === selectedNode.id) return { node: nodeById.get(t), similarity: l.similarity };
        if (t === selectedNode.id) return { node: nodeById.get(s), similarity: l.similarity };
        return null;
      })
      .filter((item: any) => item && item.node)
      .sort((a: any, b: any) => (b.similarity ?? 0) - (a.similarity ?? 0));
  }, [selectedNode, rawGraphNodes, rawGraphLinks]);

  const handleCleanupGraph = async () => {
    if (isCleaningGraph) return;
    setIsCleaningGraph(true);
    try {
      const res = await fetchWithAuth(
        `${import.meta.env.VITE_API_URL || 'http://localhost:3001'}/knowledge/cleanup`,
        { method: 'POST' },
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.message || 'Cleanup failed');
      const totalRemoved =
        (data.deletedOrphanTopics ?? 0) +
        (data.deletedOrphanEntities ?? 0) +
        (data.deletedNoiseTopics ?? 0) +
        (data.deletedNoiseEntities ?? 0) +
        (data.mergedTopics ?? 0) +
        (data.mergedEntities ?? 0);
      showToast(
        totalRemoved > 0
          ? `Cleaned ${totalRemoved} nodes (${(data.deletedOrphanTopics ?? 0) + (data.deletedOrphanEntities ?? 0)} orphans, ${(data.deletedNoiseTopics ?? 0) + (data.deletedNoiseEntities ?? 0)} noise, ${(data.mergedTopics ?? 0) + (data.mergedEntities ?? 0)} merged).`
          : 'Knowledge graph is already clean!',
        'success',
      );
      await fetchKnowledge();
    } catch (err: any) {
      showToast(err?.message || 'Failed to clean knowledge graph', 'error');
    } finally {
      setIsCleaningGraph(false);
    }
  };
  const activeArtifactTask = selectedArtifact
    ? (activeTasks || []).find((t: any) => t.artifactId === selectedArtifact.id && t.taskType !== 'REINDEX') ||
      (activeTasks || []).find((t: any) => t.artifactId === selectedArtifact.id)
    : null;
  const artifactErrors = selectedArtifact
    ? (persistentErrors || []).filter((e: any) => e.artifactId === selectedArtifact.id)
    : [];
  const isTaskTranslating = isTranslating || activeArtifactTask?.taskType === 'TRANSLATE';
  const isTaskFormatting = isFormatting || activeArtifactTask?.taskType === 'FORMAT';

  const handleCopyDocument = async (artifact: any) => {
    const text = artifact?.content || '';
    if (!text.trim()) {
      showToast('No document content available to copy.', 'info');
      return;
    }
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        const textarea = document.createElement('textarea');
        textarea.value = text;
        textarea.style.position = 'fixed';
        textarea.style.opacity = '0';
        document.body.appendChild(textarea);
        textarea.select();
        document.execCommand('copy');
        document.body.removeChild(textarea);
      }
      setCopiedArtifactId(artifact.id);
      showToast('Document copied to clipboard!', 'success');
      setTimeout(() => setCopiedArtifactId((prev) => (prev === artifact.id ? null : prev)), 2000);
    } catch (err: any) {
      showToast(`Failed to copy document: ${err?.message || 'Clipboard unavailable'}`, 'error');
    }
  };
  return (
    <>
{/* KNOWLEDGE TAB */}
          {activeTab === 'KNOWLEDGE' && (
            <div className="w-full glass-panel p-4 md:p-6 flex flex-col h-full min-h-0 relative overflow-hidden">

              {/* Knowledge Top Bar */}
              <div className="flex flex-wrap justify-between items-center gap-3 mb-5 shrink-0 pb-3.5 border-b border-white/[0.06]">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-full bg-gradient-to-br from-indigo-500/30 to-violet-500/20 border border-indigo-400/30 flex items-center justify-center shrink-0">
                    <BrainCircuit className="w-5 h-5 text-indigo-300" />
                  </div>
                  <div className="min-w-0">
                    <h2 className="text-lg md:text-xl font-bold text-white leading-tight truncate">Your Knowledge</h2>
                    <div className="flex items-center gap-2 text-[11px] text-synora-text-secondary">
                      <span className="tabular-nums">{artifacts.length} docs</span>
                      <span className="opacity-40">•</span>
                      <span className="tabular-nums">{graphData?.meta?.totalTopics ?? 0} topics</span>
                      <span className="opacity-40">•</span>
                      <span className="tabular-nums">{graphData?.meta?.totalEntities ?? 0} entities</span>
                      {insights.length > 0 && (
                        <>
                          <span className="opacity-40">•</span>
                          <span className="tabular-nums text-synora-accent">{insights.length} insights</span>
                        </>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex bg-black/25 p-1 rounded-full border border-white/[0.07]">
                  <button onClick={() => { setKnowledgeView('LIST'); setSelectedArtifact(null); setArtifactDiagram(null); }} className={`flex items-center gap-1.5 px-4 py-1.5 rounded-full text-xs md:text-sm font-medium transition-all duration-300 ${knowledgeView === 'LIST' ? 'bg-gradient-to-r from-indigo-500 to-violet-500 text-white shadow-lg shadow-indigo-500/30' : 'text-synora-text-secondary hover:text-white'}`}>
                    <ListIcon className="w-3.5 h-3.5" /> List
                  </button>
                  <button onClick={() => { setKnowledgeView('GRAPH'); setSelectedArtifact(null); setArtifactDiagram(null); }} className={`flex items-center gap-1.5 px-4 py-1.5 rounded-full text-xs md:text-sm font-medium transition-all duration-300 ${knowledgeView === 'GRAPH' ? 'bg-gradient-to-r from-indigo-500 to-violet-500 text-white shadow-lg shadow-indigo-500/30' : 'text-synora-text-secondary hover:text-white'}`}>
                    <Network className="w-3.5 h-3.5" /> Graph
                  </button>
                  <button onClick={() => { setKnowledgeView('INSIGHTS'); setSelectedArtifact(null); setArtifactDiagram(null); }} className={`flex items-center gap-1.5 px-4 py-1.5 rounded-full text-xs md:text-sm font-medium transition-all duration-300 ${knowledgeView === 'INSIGHTS' ? 'bg-gradient-to-r from-indigo-500 to-violet-500 text-white shadow-lg shadow-indigo-500/30' : 'text-synora-text-secondary hover:text-white'}`}>
                    <Sparkles className="w-3.5 h-3.5" /> Insights
                  </button>
                </div>
              </div>

              {isLoadingKnowledge ? (
                <div className="flex flex-col items-center justify-center flex-1 text-synora-text-secondary">
                  <Loader2 className="w-10 h-10 animate-spin text-synora-accent mb-4" />
                  <p>Loading Knowledge Graph...</p>
                </div>
              ) : (
                <div className="flex-1 min-h-0 w-full relative rounded-xl overflow-hidden" ref={graphContainerRef}>
                  {knowledgeView === 'LIST' ? (() => {
                    const q = listSearchQuery.trim().toLowerCase();
                    const visibleArtifacts = artifacts.filter((a: any) => {
                      if (listTypeFilter === 'ALL' && !showWebSearches && a.type === 'WEB_SEARCH') return false;
                      if (listTypeFilter !== 'ALL' && a.type !== listTypeFilter) return false;
                      if (selectedCollectionId && !a.collections?.some((c: any) => c.id === selectedCollectionId)) return false;
                      if (!q) return true;
                      const hay = [
                        a.title || '',
                        typeof a.summary === 'string' ? a.summary : a.summary?.text || '',
                        a.sourceUrl || '',
                        ...(a.topics || []).map((t: any) => t.name || ''),
                      ].join(' ').toLowerCase();
                      return hay.includes(q);
                    });

                    const activeCollectionName = selectedCollectionId
                      ? collections.find((c: any) => c.id === selectedCollectionId)?.name || 'Collection'
                      : 'All Documents';

                    return (
                    <div className={`grid grid-cols-1 gap-5 h-full min-h-0 ${
                      showCollections
                        ? 'lg:grid-cols-[240px_1fr] xl:grid-cols-[256px_1fr]'
                        : 'lg:grid-cols-[1fr_320px] xl:grid-cols-[1fr_360px]'
                    }`}>
                      {/* Collections Rail */}
                      {showCollections && (
                        <aside className="flex flex-col min-w-0 min-h-0 lg:border-r lg:border-synora-border/60 lg:pr-4 overflow-y-auto custom-scrollbar">
                          <div className="flex items-center justify-between gap-2 mb-3 shrink-0">
                            <h3 className="text-xs font-bold uppercase tracking-wider text-synora-text-secondary flex items-center gap-1.5">
                              <Layers className="w-3.5 h-3.5 text-synora-accent shrink-0" />
                              Collections
                            </h3>
                            <div className="flex items-center gap-1 shrink-0">
                              <button onClick={() => setShowNewCollectionModal(true)} className="w-7 h-7 flex items-center justify-center bg-synora-accent/15 text-synora-accent border border-synora-accent/30 rounded-lg hover:bg-synora-accent hover:text-white transition-colors" title="New Collection">
                                <Plus className="w-3.5 h-3.5" />
                              </button>
                              <button onClick={() => setShowCollections(false)} className="w-7 h-7 flex items-center justify-center bg-synora-bg border border-synora-border text-synora-text-secondary rounded-lg hover:text-white hover:border-synora-accent/40 transition-colors" title="Hide Collections & Show Hub">
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>

                          <div className="flex flex-col gap-1.5">
                            <button
                              onClick={() => setSelectedCollectionId(null)}
                              className={`flex items-center justify-between px-3 py-2.5 rounded-xl border text-sm transition-all ${selectedCollectionId === null ? 'bg-synora-accent/15 border-synora-accent/40 text-white font-semibold' : 'bg-synora-bg/50 border-transparent text-synora-text-secondary hover:bg-synora-surface/60 hover:text-white'}`}
                            >
                              <span className="truncate mr-2">All Documents</span>
                              <span className="bg-synora-bg/80 border border-synora-border/70 px-2 py-0.5 rounded-full text-[10px] tabular-nums shrink-0">{artifacts.length}</span>
                            </button>
                            {collections.map((col: any) => (
                              <div
                                key={col.id}
                                onClick={() => setSelectedCollectionId(col.id)}
                                role="button"
                                tabIndex={0}
                                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') setSelectedCollectionId(col.id); }}
                                className={`group flex items-center justify-between gap-2 px-3 py-2.5 rounded-2xl border text-sm transition-all cursor-pointer ${selectedCollectionId === col.id ? 'bg-synora-accent/15 border-synora-accent/40 text-white font-semibold' : 'bg-white/[0.03] border-transparent text-synora-text-secondary hover:bg-white/[0.06] hover:text-white'}`}
                              >
                                <span className="truncate flex-1" title={col.name}>{col.name}</span>
                                <div className="flex items-center gap-1 shrink-0">
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setCollectionToDelete(col);
                                    }}
                                    title={`Delete "${col.name}"`}
                                    aria-label={`Delete collection ${col.name}`}
                                    className="opacity-0 group-hover:opacity-100 focus:opacity-100 p-1 rounded-full text-synora-text-secondary hover:text-rose-300 hover:bg-rose-500/15 transition-all"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                  <span className="bg-black/30 border border-white/[0.08] px-2 py-0.5 rounded-full text-[10px] tabular-nums">{col.artifacts?.length || 0}</span>
                                </div>
                              </div>
                            ))}
                          </div>
                        </aside>
                      )}

                      {/* Documents Workspace Column */}
                      <div className="flex flex-col min-w-0 min-h-0">
                        {/* Search + Type Filter Bar */}
                        <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 mb-4 shrink-0">
                          <div className="flex items-center gap-2 flex-1 min-w-0">
                            {!showCollections && (
                              <button onClick={() => setShowCollections(true)} className="h-9 px-2.5 bg-synora-bg border border-synora-border rounded-xl hover:border-synora-accent/50 text-synora-text-secondary hover:text-white transition-colors shrink-0 flex items-center gap-1.5 text-xs font-medium" title="Show Collections">
                                <Layers className="w-3.5 h-3.5" />
                                <span className="hidden sm:inline">Collections</span>
                              </button>
                            )}
                            <div className="relative flex-1 min-w-0">
                              <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-synora-text-secondary" />
                              <input
                                type="text"
                                placeholder={`Search ${activeCollectionName.toLowerCase()}...`}
                                value={listSearchQuery}
                                onChange={e => setListSearchQuery(e.target.value)}
                                className="w-full h-10 bg-black/30 border border-white/[0.08] rounded-full pl-9 pr-8 text-xs md:text-sm text-white placeholder:text-synora-text-secondary/65 focus:outline-none focus:border-indigo-400/60 focus:ring-4 focus:ring-indigo-500/15 transition-all"
                              />
                              {listSearchQuery && (
                                <button
                                  onClick={() => setListSearchQuery('')}
                                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-synora-text-secondary hover:text-white"
                                >
                                  <X className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </div>

                          <div className="flex items-center gap-1 overflow-x-auto custom-scrollbar shrink-0">
                            {(['ALL', 'URL', 'PDF', 'TEXT', 'WEB_SEARCH'] as const).map((t) => {
                              const label = t === 'ALL' ? 'All' : t === 'WEB_SEARCH' ? 'Web' : t;
                              const active = listTypeFilter === t;
                              return (
                                <button
                                  key={t}
                                  onClick={() => {
                                    setListTypeFilter(t);
                                    if (t === 'WEB_SEARCH') setShowWebSearches(true);
                                  }}
                                  className={`px-2.5 py-1.5 rounded-lg text-[11px] font-medium whitespace-nowrap border transition-colors ${active ? 'bg-synora-accent/15 border-synora-accent/40 text-synora-accent' : 'bg-synora-bg/60 border-synora-border/70 text-synora-text-secondary hover:text-white'}`}
                                >
                                  {label}
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        {/* Sub-label */}
                        <div className="flex items-center justify-between text-xs text-synora-text-secondary mb-3 shrink-0 px-0.5">
                          <span className="font-medium text-white/90">{activeCollectionName}</span>
                          <span className="tabular-nums">{visibleArtifacts.length} {visibleArtifacts.length === 1 ? 'document' : 'documents'}</span>
                        </div>

                        {/* Responsive Document Grid */}
                        <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar pr-1.5 pb-6">
                          {visibleArtifacts.length === 0 ? (
                            <div className="flex flex-col items-center justify-center text-center py-14 px-6 bg-synora-bg/40 rounded-2xl border border-dashed border-synora-border">
                              <FileText className="w-9 h-9 text-synora-text-secondary/50 mb-3" />
                              <p className="text-sm font-medium text-white mb-1">No matching documents</p>
                              <p className="text-xs text-synora-text-secondary max-w-sm">
                                {listSearchQuery || listTypeFilter !== 'ALL'
                                  ? 'Try clearing your search or switching the document type filter.'
                                  : 'Capture a URL, PDF, or note to start building your knowledge base.'}
                              </p>
                              {(listSearchQuery || listTypeFilter !== 'ALL') && (
                                <button
                                  onClick={() => { setListSearchQuery(''); setListTypeFilter('ALL'); }}
                                  className="mt-4 px-3.5 py-1.5 rounded-lg text-xs font-medium bg-synora-surface border border-synora-border text-white hover:border-synora-accent/50 transition-colors"
                                >
                                  Reset Filters
                                </button>
                              )}
                            </div>
                          ) : (
                            <div className="grid grid-cols-1 xl:grid-cols-2 gap-3.5">
                              {visibleArtifacts.map((artifact: any) => {
                                const badgeClass =
                                  artifact.type === 'URL'
                                    ? 'bg-blue-500/10 text-blue-300 border-blue-500/25'
                                    : artifact.type === 'PDF'
                                      ? 'bg-rose-500/10 text-rose-300 border-rose-500/25'
                                      : artifact.type === 'IMAGE'
                                        ? 'bg-amber-500/10 text-amber-300 border-amber-500/25'
                                        : artifact.type === 'WEB_SEARCH'
                                          ? 'bg-cyan-500/10 text-cyan-300 border-cyan-500/25'
                                          : 'bg-emerald-500/10 text-emerald-300 border-emerald-500/25';
                                const topicList = Array.isArray(artifact.topics) ? artifact.topics.slice(0, 3) : [];
                                return (
                                  <div
                                    key={artifact.id}
                                    onClick={() => setSelectedArtifact(artifact)}
                                    className="glass-card flex flex-col p-5 cursor-pointer group"
                                  >
                                    <div className="flex items-center justify-between gap-2 mb-2.5">
                                      <div className="flex items-center gap-1.5 min-w-0">
                                        <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border uppercase tracking-wide ${badgeClass}`}>
                                          {artifact.type === 'WEB_SEARCH' ? 'WEB' : artifact.type}
                                        </span>
                                        {(artifact.status === 'pending' || artifact.status === 'processing') && (
                                          <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-amber-500/10 text-amber-300 border border-amber-500/20 flex items-center gap-1">
                                            <Loader2 className="w-2.5 h-2.5 animate-spin" /> Analyzing
                                          </span>
                                        )}
                                        {artifact.status === 'cancelled' && (
                                          <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-slate-500/15 text-slate-300 border border-slate-500/25">
                                            Cancelled
                                          </span>
                                        )}
                                      </div>
                                      <div className="flex items-center gap-1.5 shrink-0">
                                        {artifact.type === 'TEXT' && artifact.collections?.some((c: any) => c.name === 'Drafts') && (
                                          <button
                                            onClick={(e) => {
                                              e.stopPropagation();
                                              setDraftText(artifact.content || '');
                                              setDraftTitle(artifact.title || '');
                                              setActiveDraftId(artifact.id);
                                              setActiveTab('CREATE');
                                            }}
                                            className="text-[11px] px-2 py-0.5 bg-blue-500/10 hover:bg-blue-500/20 rounded-md text-blue-300 transition-colors flex items-center gap-1"
                                          >
                                            <Edit3 className="w-3 h-3" /> Edit
                                          </button>
                                        )}
                                        <button
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            if (collections.length === 0) return showToast("Create a collection first!", "error");
                                            setShowAddToCollectionModal({ artifactId: artifact.id });
                                          }}
                                          title="Add to collection"
                                          aria-label="Add to collection"
                                          className="text-[11px] px-2 py-0.5 bg-synora-surface border border-synora-border/70 hover:border-synora-accent/40 hover:text-synora-accent rounded-md text-synora-text-secondary transition-colors flex items-center gap-1 whitespace-nowrap"
                                        >
                                          <FolderPlus className="w-3 h-3" />
                                          <span>Collection</span>
                                        </button>
                                        <span className="text-[11px] text-synora-text-secondary/80 whitespace-nowrap tabular-nums">{new Date(artifact.createdAt).toLocaleDateString()}</span>
                                      </div>
                                    </div>

                                    {editingTitleId === artifact.id ? (
                                      <div className="flex items-center gap-2 mb-1.5" onClick={e => e.stopPropagation()}>
                                        <input
                                          id={`title-input-${artifact.id}`}
                                          autoFocus
                                          className="flex-1 bg-synora-bg border border-synora-accent/50 rounded-lg px-3 py-1.5 text-sm text-white focus:outline-none focus:ring-2 focus:ring-synora-accent/40"
                                          value={editingTitleValue}
                                          onChange={e => setEditingTitleValue(e.target.value)}
                                          onKeyDown={e => {
                                            if (e.key === 'Enter') renameArtifact(artifact.id, editingTitleValue);
                                            if (e.key === 'Escape') setEditingTitleId(null);
                                          }}
                                        />
                                        <button onClick={() => renameArtifact(artifact.id, editingTitleValue)} className="p-1.5 rounded-lg bg-synora-accent/20 text-synora-accent hover:bg-synora-accent hover:text-white transition-colors text-xs font-bold shrink-0">Save</button>
                                        <button onClick={() => setEditingTitleId(null)} className="p-1.5 rounded-lg bg-synora-surface border border-synora-border text-synora-text-secondary hover:text-white transition-colors shrink-0">✕</button>
                                      </div>
                                    ) : (
                                      <div className="flex items-start gap-2 group/title mb-1.5">
                                        <h4 className="text-[15px] font-semibold text-white group-hover:text-synora-accent transition-colors leading-snug line-clamp-2 flex-1">
                                          {artifact.title || (artifact.sourceUrl ? artifact.sourceUrl.replace('synora://discovery/', 'Discovery Concept: ') : 'Processing Document...')}
                                        </h4>
                                        <button
                                          id={`rename-btn-${artifact.id}`}
                                          onClick={e => { e.stopPropagation(); setEditingTitleId(artifact.id); setEditingTitleValue(artifact.title || ''); }}
                                          className="opacity-0 group-hover/title:opacity-100 p-1 rounded-md text-synora-text-secondary hover:text-synora-accent hover:bg-synora-bg transition-all shrink-0"
                                          title="Rename"
                                        >
                                          <Edit3 className="w-3.5 h-3.5" />
                                        </button>
                                      </div>
                                    )}

                                    <p className="text-xs leading-relaxed text-synora-text-secondary line-clamp-2 mb-3">
                                      {(typeof artifact.summary === 'string' ? artifact.summary : artifact.summary?.text) || artifact.content?.substring(0, 160) || 'No preview available yet.'}
                                    </p>

                                    {topicList.length > 0 && (
                                      <div className="flex flex-wrap gap-1.5 mt-auto pt-2.5 border-t border-synora-border/50">
                                        {topicList.map((topic: any) => (
                                          <span
                                            key={topic.id || topic.name}
                                            className="text-[10px] font-medium px-2 py-0.5 rounded-md bg-violet-500/10 text-violet-200/90 border border-violet-500/20 truncate max-w-[160px]"
                                          >
                                            {topic.name}
                                          </span>
                                        ))}
                                      </div>
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Knowledge Categories Hub (when Collections Rail is hidden) */}
                      {!showCollections && (
                        <aside className="flex flex-col min-w-0 min-h-0 lg:border-l lg:border-synora-border/60 lg:pl-4 overflow-y-auto custom-scrollbar">
                          <h3 className="text-xs font-bold uppercase tracking-wider mb-3 flex items-center gap-1.5 text-synora-text-secondary shrink-0">
                            <Compass className="w-3.5 h-3.5 text-synora-accent shrink-0" />
                            Knowledge Hub
                          </h3>
                          {radialCategories.length === 0 ? (
                            <p className="text-xs text-synora-text-secondary py-8 text-center bg-synora-bg/30 rounded-xl border border-synora-border/50">Your knowledge graph is empty.</p>
                          ) : (
                            <div className="grid grid-cols-1 gap-2.5 pb-4">
                              {radialCategories.map((cat: any) => (
                                <button
                                  key={cat.id}
                                  onClick={() => setActiveRadialCategory(cat)}
                                  className="group flex items-center justify-between gap-3 bg-synora-bg/65 hover:bg-synora-surface border border-synora-border/80 hover:border-synora-accent/50 rounded-xl p-3.5 transition-all text-left"
                                >
                                  <div className="min-w-0">
                                    <h4 className="text-sm font-semibold text-white truncate" title={cat.title}>{cat.title}</h4>
                                    <p className="text-[11px] text-synora-text-secondary mt-0.5 tabular-nums">{cat.items.length} items • radial view</p>
                                  </div>
                                  <div className="w-8 h-8 rounded-lg bg-synora-surface border border-synora-border flex items-center justify-center group-hover:border-synora-accent/50 transition-colors shrink-0">
                                    <Network className="w-4 h-4 text-synora-text-secondary group-hover:text-synora-accent" />
                                  </div>
                                </button>
                              ))}
                            </div>
                          )}
                        </aside>
                      )}
                    </div>
                    );
                  })() : knowledgeView === 'INSIGHTS' ? (() => {
                    const gapCount = insights.filter((i: any) => i.type === 'GAP').length;
                    const conflictCount = insights.filter((i: any) => i.type === 'CONFLICT').length;
                    const evolutionCount = insights.filter((i: any) => i.type === 'EVOLUTION').length;
                    const visibleInsights =
                      insightTypeFilter === 'ALL'
                        ? insights
                        : insights.filter((i: any) => i.type === insightTypeFilter);

                    const runGenerateInsights = async (mode: 'replace' | 'append' = 'replace') => {
                      if (isGeneratingInsights) return;
                      setIsGeneratingInsights(true);
                      const exec = async (signal?: AbortSignal) => {
                        const res = await fetchWithAuth(
                          `${import.meta.env.VITE_API_URL || 'http://localhost:3001'}/knowledge/insights/generate?mode=${mode}`,
                          { method: 'POST', signal },
                        );
                        if (!res.ok) {
                          const err = await res.json().catch(() => ({}));
                          throw new Error(err.message || 'Failed to generate insights');
                        }
                        setInsights(await res.json());
                      };
                      if (runTrackedTask) {
                        await runTrackedTask(
                          {
                            taskType: 'INSIGHTS',
                            artifactTitle: mode === 'append' ? 'Discover New Insights' : 'Fresh Insights Analysis',
                            targetTab: 'KNOWLEDGE',
                            stage: 'Analyzing Graph',
                            message:
                              mode === 'append'
                                ? 'Finding new gaps, tensions & evolution'
                                : 'Synthesizing cluster-grounded insights',
                            expectedMs: 30_000,
                            successMessage:
                              mode === 'append'
                                ? 'Discovered new AI Knowledge Insights!'
                                : 'AI Knowledge Insights refreshed!',
                          },
                          exec,
                        );
                      } else {
                        try { await exec(); } catch (e: any) { showToast(e?.message || 'Failed to generate insights', 'error'); }
                      }
                      setIsGeneratingInsights(false);
                    };

                    const handleDeleteInsight = async (insightId: string) => {
                      try {
                        const res = await fetchWithAuth(
                          `${import.meta.env.VITE_API_URL || 'http://localhost:3001'}/knowledge/insights/${encodeURIComponent(insightId)}`,
                          { method: 'DELETE' },
                        );
                        if (!res.ok) throw new Error('Failed to remove insight');
                        setInsights((prev: any[]) => prev.filter((i: any) => i.id !== insightId));
                      } catch (err: any) {
                        showToast(err?.message || 'Failed to remove insight', 'error');
                      }
                    };

                    const handleSourceClick = (src: string) => {
                      const lower = src.trim().toLowerCase();
                      const match = artifacts.find(
                        (a: any) => (a.title || '').trim().toLowerCase() === lower,
                      );
                      if (match) {
                        setSelectedArtifact(match);
                      } else {
                        setListSearchQuery(src);
                        setKnowledgeView('LIST');
                      }
                    };

                    return (
                    <div className="w-full h-full flex flex-col min-h-0 p-4 md:p-6 bg-black/20 rounded-[24px] overflow-y-auto custom-scrollbar">
                      {/* Insights Header & Actions */}
                      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-6 pb-4 border-b border-white/[0.06] shrink-0">
                        <div>
                          <div className="flex items-center gap-2.5 flex-wrap">
                            <h3 className="text-xl font-bold flex items-center gap-2 text-white">
                              <Sparkles className="w-5 h-5 text-indigo-300" /> AI Knowledge Insights
                            </h3>
                            <span className="text-[10px] font-semibold px-2.5 py-0.5 rounded-full bg-emerald-500/10 text-emerald-300 border border-emerald-400/20">
                              Auto-updates
                            </span>
                          </div>
                          <p className="text-xs md:text-sm text-synora-text-secondary mt-1">
                            Cluster-grounded analysis scaled to your library — only reports real tensions, gaps & evolution.
                          </p>
                        </div>
                        <div className="flex items-center gap-2 shrink-0 flex-wrap">
                          {insights.length > 0 && (
                            <button
                              onClick={() => runGenerateInsights('replace')}
                              disabled={isGeneratingInsights}
                              className="glass-button py-2 px-4 text-xs md:text-sm flex items-center justify-center gap-2"
                              title="Clear current insights and run a fresh analysis across your latest docs"
                            >
                              <BrainCircuit className="w-4 h-4 text-indigo-300" />
                              Fresh Analysis
                            </button>
                          )}
                          <button
                            onClick={() => runGenerateInsights(insights.length > 0 ? 'append' : 'replace')}
                            disabled={isGeneratingInsights}
                            className="btn-primary py-2 px-5 text-xs md:text-sm flex items-center justify-center gap-2 shrink-0"
                          >
                            {isGeneratingInsights ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                            {isGeneratingInsights
                              ? 'Analyzing...'
                              : insights.length > 0
                                ? 'Discover More'
                                : 'Generate Insights'}
                          </button>
                        </div>
                      </div>

                      {insights.length > 0 && (
                        <div className="flex flex-wrap items-center gap-2 mb-5 shrink-0">
                          {([
                            { id: 'ALL', label: 'All', count: insights.length, cls: 'bg-indigo-500/20 border-indigo-400/40 text-indigo-200' },
                            { id: 'GAP', label: 'Knowledge Gaps', count: gapCount, cls: 'bg-orange-500/15 border-orange-400/40 text-orange-300' },
                            { id: 'CONFLICT', label: 'Conflicts', count: conflictCount, cls: 'bg-rose-500/15 border-rose-400/40 text-rose-300' },
                            { id: 'EVOLUTION', label: 'Evolution', count: evolutionCount, cls: 'bg-purple-500/15 border-purple-400/40 text-purple-300' },
                          ] as const).map((pill) => (
                            <button
                              key={pill.id}
                              onClick={() => setInsightTypeFilter(pill.id)}
                              className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-medium border transition-all ${insightTypeFilter === pill.id ? pill.cls : 'bg-white/[0.04] border-white/[0.08] text-synora-text-secondary hover:text-white hover:bg-white/[0.08]'}`}
                            >
                              <span>{pill.label}</span>
                              <span className="tabular-nums opacity-80">({pill.count})</span>
                            </button>
                          ))}
                        </div>
                      )}

                      {insights.length === 0 ? (
                        <div className="flex-1 flex flex-col items-center justify-center py-12 px-6">
                          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 max-w-3xl w-full mb-7">
                            <div className="glass-card !rounded-[22px] p-5 border-orange-400/15">
                              <span className="text-[10px] font-bold uppercase tracking-wider text-orange-300">Knowledge Gap</span>
                              <p className="text-xs text-synora-text-secondary mt-1.5 leading-relaxed">Spots missing bridges between related topics you have captured separately.</p>
                            </div>
                            <div className="glass-card !rounded-[22px] p-5 border-rose-400/15">
                              <span className="text-[10px] font-bold uppercase tracking-wider text-rose-300">Conflict</span>
                              <p className="text-xs text-synora-text-secondary mt-1.5 leading-relaxed">Only flagged when genuinely related documents disagree or present opposing trade-offs.</p>
                            </div>
                            <div className="glass-card !rounded-[22px] p-5 border-purple-400/15">
                              <span className="text-[10px] font-bold uppercase tracking-wider text-purple-300">Evolution</span>
                              <p className="text-xs text-synora-text-secondary mt-1.5 leading-relaxed">Traces how your focus and understanding deepen across time.</p>
                            </div>
                          </div>
                          <p className="text-sm text-synora-text-secondary mb-4 text-center">No insights generated yet. Run an intelligent synthesis across your documents.</p>
                          <button
                            onClick={() => runGenerateInsights('replace')}
                            disabled={isGeneratingInsights}
                            className="btn-primary py-2.5 px-6 text-sm flex items-center gap-2"
                          >
                            {isGeneratingInsights ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                            Generate Insights
                          </button>
                        </div>
                      ) : visibleInsights.length === 0 ? (
                        <div className="py-12 text-center bg-white/[0.03] rounded-[24px] border border-white/[0.07] text-sm text-synora-text-secondary">
                          No insights match this filter.
                        </div>
                      ) : (
                        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5 pb-4">
                          {visibleInsights.map((insight: any) => {
                            const accentBar =
                              insight.type === 'GAP'
                                ? 'bg-gradient-to-r from-orange-400 to-amber-500'
                                : insight.type === 'EVOLUTION'
                                  ? 'bg-gradient-to-r from-purple-400 to-indigo-500'
                                  : 'bg-gradient-to-r from-rose-400 to-red-500';
                            const badgeStyle =
                              insight.type === 'GAP'
                                ? 'bg-orange-500/12 text-orange-300 border-orange-400/25'
                                : insight.type === 'EVOLUTION'
                                  ? 'bg-purple-500/12 text-purple-300 border-purple-400/25'
                                  : 'bg-rose-500/12 text-rose-300 border-rose-400/25';
                            const badgeLabel =
                              insight.type === 'GAP'
                                ? 'KNOWLEDGE GAP'
                                : insight.type === 'EVOLUTION'
                                  ? 'TEMPORAL EVOLUTION'
                                  : 'CONFLICT DETECTED';
                            return (
                              <article key={insight.id} className="glass-card !rounded-[26px] p-6 relative overflow-hidden flex flex-col group">
                                <div className={`absolute top-0 left-0 w-full h-1 ${accentBar}`} />
                                <div className="flex items-center justify-between gap-2 mb-3.5">
                                  <span className={`text-[10px] font-bold px-2.5 py-1 rounded-full border tracking-wide ${badgeStyle}`}>
                                    {badgeLabel}
                                  </span>
                                  <div className="flex items-center gap-2 shrink-0">
                                    {insight.createdAt && (
                                      <span className="text-[10px] text-synora-text-secondary tabular-nums">
                                        {new Date(insight.createdAt).toLocaleDateString()}
                                      </span>
                                    )}
                                    <button
                                      onClick={() => handleDeleteInsight(insight.id)}
                                      title="Dismiss insight"
                                      aria-label="Dismiss insight"
                                      className="opacity-0 group-hover:opacity-100 p-1 rounded-full text-synora-text-secondary hover:text-rose-300 hover:bg-rose-500/15 transition-all"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                </div>
                                <h4 className="text-lg font-bold text-white mb-2.5 leading-snug">{insight.title}</h4>
                                <p className="text-sm text-synora-text-secondary leading-relaxed mb-5 flex-1">{insight.description}</p>
                                {Array.isArray(insight.sources) && insight.sources.length > 0 && (
                                  <div className="pt-3.5 border-t border-white/[0.06]">
                                    <span className="block text-[10px] font-semibold uppercase tracking-wider text-synora-text-secondary/70 mb-2">Connected Sources</span>
                                    <div className="flex flex-wrap gap-1.5">
                                      {insight.sources.map((src: string) => (
                                        <button
                                          key={src}
                                          onClick={() => handleSourceClick(src)}
                                          className="text-[11px] bg-white/[0.04] hover:bg-indigo-500/15 px-2.5 py-1 rounded-full text-white/85 hover:text-indigo-200 border border-white/[0.08] hover:border-indigo-400/35 transition-colors text-left"
                                          title={`Open or search "${src}"`}
                                        >
                                          {src}
                                        </button>
                                      ))}
                                    </div>
                                  </div>
                                )}
                              </article>
                            );
                          })}
                        </div>
                      )}
                    </div>
                    );
                  })() : (
                    <div className="w-full h-full bg-synora-bg/50 border border-synora-border rounded-xl absolute inset-0">
                      {graphDimensions.width > 0 && (
                        <BrainTreeMap
                          graphData={filteredGraphData}
                          onNodeClick={(node: any) => setSelectedNode(node)}
                          selectedNodeId={selectedNode?.id}
                          width={graphDimensions.width}
                          height={graphDimensions.height}
                        />
                      )}
                      
                      {/* Top Graph Toolbar: Single-row filters + search (never overlaps or wraps) */}
                      <div className="absolute top-3 left-3 right-3 z-10 flex items-center justify-between gap-2 pointer-events-none flex-wrap">
                        <div className="pointer-events-auto flex items-center gap-1 bg-[#141722]/95 px-1.5 py-1 rounded-xl border border-synora-border shadow-lg">
                          <button
                            onClick={() => setGraphShowArtifacts(v => !v)}
                            className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium whitespace-nowrap transition-colors ${graphShowArtifacts ? 'bg-emerald-500/15 text-emerald-200 border border-emerald-500/30' : 'text-synora-text-secondary border border-transparent opacity-55 hover:opacity-85'}`}
                          >
                            <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0"></span>
                            <span>Docs</span>
                            <span className="text-[11px] opacity-75 tabular-nums">{graphData?.meta?.totalArtifacts ?? rawGraphNodes.filter((n: any) => n.group === 'artifact').length}</span>
                          </button>
                          <button
                            onClick={() => setGraphShowTopics(v => !v)}
                            className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium whitespace-nowrap transition-colors ${graphShowTopics ? 'bg-violet-500/15 text-violet-200 border border-violet-500/30' : 'text-synora-text-secondary border border-transparent opacity-55 hover:opacity-85'}`}
                          >
                            <span className="w-2 h-2 rounded-full bg-violet-500 shrink-0"></span>
                            <span>Topics</span>
                            <span className="text-[11px] opacity-75 tabular-nums">{filteredGraphData.nodes.filter((n: any) => n.group === 'topic').length}</span>
                          </button>
                          <button
                            onClick={() => setGraphShowEntities(v => !v)}
                            className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium whitespace-nowrap transition-colors ${graphShowEntities ? 'bg-blue-500/15 text-blue-200 border border-blue-500/30' : 'text-synora-text-secondary border border-transparent opacity-55 hover:opacity-85'}`}
                          >
                            <span className="w-2 h-2 rounded-full bg-blue-500 shrink-0"></span>
                            <span>Entities</span>
                            <span className="text-[11px] opacity-75 tabular-nums">{filteredGraphData.nodes.filter((n: any) => n.group === 'entity').length}</span>
                          </button>
                          <button
                            onClick={() => setGraphShowSemantic(v => !v)}
                            className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium whitespace-nowrap transition-colors ${graphShowSemantic ? 'bg-teal-500/15 text-teal-200 border border-teal-500/30' : 'text-synora-text-secondary border border-transparent opacity-55 hover:opacity-85'}`}
                            title="Direct links between documents with high vector similarity"
                          >
                            <span className="w-2.5 h-0.5 rounded bg-teal-400 shrink-0"></span>
                            <span>Links</span>
                            <span className="text-[11px] opacity-75 tabular-nums">{rawGraphLinks.filter((l: any) => l.kind === 'semantic').length}</span>
                          </button>

                          <div className="w-px h-5 bg-synora-border/80 mx-1 shrink-0" />

                          <button
                            onClick={() => setGraphSharedOnly(v => !v)}
                            className={`px-2.5 py-1 rounded-lg text-xs font-medium whitespace-nowrap border transition-colors ${graphSharedOnly ? 'bg-synora-accent/20 border-synora-accent/50 text-synora-accent' : 'bg-transparent border-transparent text-synora-text-secondary hover:text-white hover:bg-synora-bg/60'}`}
                            title={graphSharedOnly ? `Showing only shared topics & entities (${hiddenBySharedFilter} single-doc nodes hidden)` : 'Hide topics & entities that appear in only 1 document'}
                          >
                            {graphSharedOnly ? 'Shared only' : 'Shared only'}
                          </button>
                          <button
                            onClick={handleCleanupGraph}
                            disabled={isCleaningGraph}
                            className={`px-2.5 py-1 rounded-lg text-xs font-medium whitespace-nowrap border flex items-center gap-1.5 transition-colors disabled:opacity-50 ${orphanTotal > 0 ? 'bg-amber-500/15 border-amber-500/40 text-amber-300 hover:bg-amber-500/25' : 'bg-transparent border-transparent text-synora-text-secondary hover:text-white hover:bg-synora-bg/60'}`}
                            title="Remove orphan, duplicate, and noisy topics/entities"
                          >
                            {isCleaningGraph ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Wand2 className="w-3.5 h-3.5" />}
                            <span>Clean{orphanTotal > 0 ? ` (${orphanTotal})` : ''}</span>
                          </button>
                        </div>

                        {/* Graph Search Bar */}
                        <div className="pointer-events-auto relative w-56 shrink-0">
                          <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-synora-text-secondary" />
                          <input 
                            type="text"
                            placeholder="Search nodes..."
                            value={graphSearchQuery}
                            onChange={e => {
                              setGraphSearchQuery(e.target.value);
                              setGraphSearchSelectedIndex(0);
                            }}
                            onKeyDown={e => {
                              const filtered = filteredGraphData.nodes.filter((n: any) => n.name.toLowerCase().includes(graphSearchQuery.toLowerCase()));
                              if (e.key === 'ArrowDown') {
                                e.preventDefault();
                                setGraphSearchSelectedIndex((prev: any) => Math.min(prev + 1, filtered.length - 1));
                              } else if (e.key === 'ArrowUp') {
                                e.preventDefault();
                                setGraphSearchSelectedIndex((prev: any) => Math.max(prev - 1, 0));
                              } else if (e.key === 'Enter') {
                                e.preventDefault();
                                if (filtered[graphSearchSelectedIndex]) {
                                  const node = filtered[graphSearchSelectedIndex];
                                  setSelectedNode(node);
                                  setGraphSearchQuery("");
                                }
                              }
                            }}
                            className="w-full h-9 bg-[#141722]/95 border border-synora-border rounded-xl pl-8 pr-3 text-xs focus:border-synora-accent outline-none text-white shadow-lg"
                          />
                          {graphSearchQuery.trim() && (() => {
                            const filtered = filteredGraphData.nodes.filter((n: any) => n.name.toLowerCase().includes(graphSearchQuery.toLowerCase()));
                            const hiddenMatches = rawGraphNodes.filter((n: any) => n.name.toLowerCase().includes(graphSearchQuery.toLowerCase())).length - filtered.length;
                            return (
                              <div className="absolute top-full left-0 right-0 mt-2 bg-synora-surface border border-synora-border rounded-lg shadow-xl max-h-64 overflow-y-auto custom-scrollbar">
                                {filtered.map((node: any, index: number) => (
                                  <button
                                    key={node.id}
                                    onClick={() => {
                                      setSelectedNode(node);
                                      setGraphSearchQuery("");
                                    }}
                                    className={`w-full text-left px-3 py-2 text-xs border-b border-synora-border/50 last:border-0 truncate transition-colors ${graphSearchSelectedIndex === index ? 'bg-synora-accent/20' : 'hover:bg-synora-accent/10'}`}
                                  >
                                    {node.name}
                                  </button>
                                ))}
                                {filtered.length === 0 && (
                                  <div className="p-3 text-xs text-synora-text-secondary text-center">
                                    No visible nodes found{hiddenMatches > 0 ? ` (${hiddenMatches} hidden by filters)` : ''}
                                  </div>
                                )}
                              </div>
                            );
                          })()}
                        </div>
                      </div>


                    </div>
                  )}

                  {/* Selected Node Details Panel */}
                  {selectedNode && (
                    <div className="absolute top-0 right-0 h-full w-[350px] bg-synora-surface/95 backdrop-blur-xl border-l border-synora-border shadow-2xl p-6 flex flex-col animate-fade-in z-20">
                      <div className="flex justify-between items-start mb-6">
                        <div>
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-xs uppercase text-synora-accent font-bold tracking-wider">{selectedNode.group}</span>
                            {selectedNode.entityType && (
                              <span className="text-[10px] px-2 py-0.5 rounded-full bg-blue-500/15 text-blue-300 border border-blue-500/30 font-semibold">
                                {selectedNode.entityType}
                              </span>
                            )}
                            {typeof selectedNode.degree === 'number' && (
                              <span className="text-[10px] px-2 py-0.5 rounded-full bg-synora-bg text-synora-text-secondary border border-synora-border">
                                {selectedNode.degree} {selectedNode.group === 'artifact' ? 'links' : selectedNode.degree === 1 ? 'doc' : 'docs'}
                              </span>
                            )}
                          </div>
                          <h4 className="text-xl font-bold mt-1 text-white leading-tight">{selectedNode.name}</h4>
                        </div>
                        <button onClick={() => setSelectedNode(null)} className="text-synora-text-secondary hover:text-white p-1 bg-synora-bg rounded-lg">
                          <X className="w-5 h-5" />
                        </button>
                      </div>
                      <div className="flex-1 overflow-y-auto space-y-6">
                        {selectedNode.details && (
                          <div>
                            <h5 className="text-xs font-bold text-synora-text-secondary uppercase mb-2">Summary</h5>
                            <p className="text-sm leading-relaxed">{selectedNode.details}</p>
                          </div>
                        )}
                        {wikiSummary ? (
                          <div className="bg-synora-bg p-4 rounded-xl border border-synora-border">
                            <h5 className="text-xs font-bold text-synora-text-secondary uppercase mb-2 flex items-center gap-2"><Box className="w-4 h-4"/> Wikipedia Article</h5>
                            <p className="text-sm leading-relaxed text-white/90">{wikiSummary}</p>
                          </div>
                        ) : (
                          <button 
                            onClick={() => fetchWiki(selectedNode.name)}
                            disabled={isFetchingWiki}
                            className="w-full bg-synora-surface border border-synora-border hover:border-synora-accent text-synora-text-secondary hover:text-white rounded-xl py-3 flex items-center justify-center gap-2 transition-all text-sm"
                          >
                            {isFetchingWiki ? <Loader2 className="w-4 h-4 animate-spin" /> : <GraduationCap className="w-4 h-4" />}
                            {isFetchingWiki ? "Fetching article..." : "Fetch Wikipedia Article"}
                          </button>
                        )}
                        {relatedSemanticDocs.length > 0 && (
                          <div>
                            <h5 className="text-xs font-bold text-teal-400 uppercase mb-2 flex items-center gap-1.5">
                              <Network className="w-3.5 h-3.5" /> Semantically Related
                            </h5>
                            <div className="flex flex-col gap-1.5">
                              {relatedSemanticDocs.map((rel: any) => (
                                <button
                                  key={rel.node.id}
                                  onClick={() => setSelectedNode(rel.node)}
                                  className="flex items-center justify-between gap-2 text-left px-3 py-2 rounded-lg bg-synora-bg border border-synora-border hover:border-teal-500/50 transition-colors"
                                >
                                  <span className="text-xs text-white truncate">{rel.node.name}</span>
                                  <span className="text-[10px] font-semibold text-teal-300 shrink-0">
                                    {Math.round((rel.similarity ?? 0) * 100)}%
                                  </span>
                                </button>
                              ))}
                            </div>
                          </div>
                        )}
                        {selectedNode.sourceUrl && (
                          <div>
                            <h5 className="text-xs font-bold text-synora-text-secondary uppercase mb-2">Source</h5>
                            <a href={selectedNode.sourceUrl} target="_blank" rel="noreferrer" className="text-sm text-blue-400 hover:underline break-all">
                              {selectedNode.sourceUrl}
                            </a>
                          </div>
                        )}
                      </div>
                      <div className="pt-4 border-t border-synora-border mt-auto shrink-0">
                        <button 
                          onClick={() => {
                            setChatQuery(`Tell me everything you know about ${selectedNode.name}.`);
                            setActiveTab('CHAT');
                            setSelectedArtifact(null);
                            setArtifactDiagram(null);
                          }} 
                          className="w-full btn-primary flex items-center justify-center gap-2 py-3 shadow-lg shadow-synora-accent/20"
                        >
                          <MessageSquare className="w-5 h-5" /> Chat with AI about this
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Radial Menu Overlay */}
                  {activeRadialCategory && (
                    <RadialMenu 
                      title={activeRadialCategory.title}
                      items={activeRadialCategory.items}
                      onClose={() => setActiveRadialCategory(null)}
                      onSelect={(item) => {
                        if (item.data) {
                          if (item.data.isArtifact) {
                            setSelectedArtifact(item.data);
                          } else {
                            setSelectedNode(item.data);
                          }
                        }
                      }}
                    />
                  )}

                  {/* Editorial Artifact Reader Modal */}
                  {selectedArtifact && (() => {
                    const summaryText = typeof selectedArtifact.summary === 'string'
                      ? selectedArtifact.summary
                      : selectedArtifact.summary?.text;
                    const fontSizeClass =
                      readerFontSize === 'sm'
                        ? 'text-[14px]'
                        : readerFontSize === 'lg'
                          ? 'text-[18px]'
                          : 'text-[16px]';
                    const fontFamilyClass = readerFontFamily === 'serif' ? 'font-serif' : 'font-sans';
                    const isSafeExternalUrl =
                      typeof selectedArtifact.sourceUrl === 'string' &&
                      /^https?:\/\//i.test(selectedArtifact.sourceUrl);
                    const headingText = (children: any): string =>
                      React.Children.toArray(children)
                        .map((c: any) => (typeof c === 'string' || typeof c === 'number' ? String(c) : c?.props?.children ? headingText(c.props.children) : ''))
                        .join('');

                    return (
                    <div className="absolute inset-0 bg-[#0d0f16] z-50 flex flex-col animate-fade-in rounded-xl border border-synora-border overflow-hidden">
                      {/* Compact Reader Top Bar + Reading Progress Line */}
                      <header className="relative flex flex-wrap items-center justify-between gap-3 px-4 md:px-6 py-3.5 border-b border-synora-border/80 bg-[#12151f] shrink-0">
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2 mb-1 flex-wrap">
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full border bg-synora-surface text-synora-accent border-synora-accent/30 uppercase tracking-wide">
                              {selectedArtifact.type === 'WEB_SEARCH' ? 'WEB' : selectedArtifact.type}
                            </span>
                            {(selectedArtifact.status === 'pending' || selectedArtifact.status === 'processing') && (
                              <span className="text-[10px] font-medium px-2 py-0.5 rounded-full border bg-amber-500/10 text-amber-300 border-amber-500/20 inline-flex items-center gap-1">
                                <Loader2 className="w-2.5 h-2.5 animate-spin" /> Analyzing...
                              </span>
                            )}
                            <span className="text-[11px] text-synora-text-secondary tabular-nums">
                              {new Date(selectedArtifact.createdAt).toLocaleDateString()}
                            </span>
                            {readerStats.words > 0 && (
                              <>
                                <span className="text-synora-text-secondary/40 text-[11px]">•</span>
                                <span className="text-[11px] text-synora-text-secondary flex items-center gap-1 tabular-nums">
                                  <Clock className="w-3 h-3" /> {readerStats.readMinutes} min read ({readerStats.words.toLocaleString()} words)
                                </span>
                              </>
                            )}
                            {isSafeExternalUrl && (
                              <>
                                <span className="text-synora-text-secondary/40 text-[11px]">•</span>
                                <a
                                  href={selectedArtifact.sourceUrl}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="text-[11px] text-synora-accent hover:underline inline-flex items-center gap-1 max-w-[200px] truncate"
                                  title={selectedArtifact.sourceUrl}
                                >
                                  <ExternalLink className="w-3 h-3 shrink-0" /> Source
                                </a>
                              </>
                            )}
                          </div>

                          {editingTitleId === selectedArtifact.id ? (
                            <div className="flex items-center gap-2 mt-1 max-w-2xl">
                              <input
                                id="modal-title-input"
                                autoFocus
                                className="flex-1 bg-synora-bg border border-synora-accent/50 rounded-lg px-3 py-1.5 text-base md:text-lg font-bold text-white focus:outline-none focus:ring-2 focus:ring-synora-accent/40"
                                value={editingTitleValue}
                                onChange={e => setEditingTitleValue(e.target.value)}
                                onKeyDown={e => {
                                  if (e.key === 'Enter') renameArtifact(selectedArtifact.id, editingTitleValue);
                                  if (e.key === 'Escape') setEditingTitleId(null);
                                }}
                              />
                              <button onClick={() => renameArtifact(selectedArtifact.id, editingTitleValue)} className="px-3 py-1.5 rounded-lg bg-synora-accent/20 text-synora-accent hover:bg-synora-accent hover:text-white transition-colors text-xs font-bold shrink-0">Save</button>
                              <button onClick={() => setEditingTitleId(null)} className="px-2.5 py-1.5 rounded-lg bg-synora-surface border border-synora-border text-synora-text-secondary hover:text-white transition-colors text-xs shrink-0">✕</button>
                            </div>
                          ) : (
                            <div className="flex items-center gap-2 group/modal-title min-w-0">
                              <h2 className="text-lg md:text-xl font-bold text-white truncate" title={selectedArtifact.title || ''}>
                                {selectedArtifact.title || (selectedArtifact.sourceUrl ? selectedArtifact.sourceUrl.replace('synora://discovery/', 'Discovery Concept: ') : 'Unknown Document')}
                              </h2>
                              <button
                                id="modal-rename-btn"
                                onClick={() => { setEditingTitleId(selectedArtifact.id); setEditingTitleValue(selectedArtifact.title || ''); }}
                                className="opacity-0 group-hover/modal-title:opacity-100 p-1 rounded-md text-synora-text-secondary hover:text-synora-accent hover:bg-synora-surface transition-all shrink-0"
                                title="Rename document"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          )}
                        </div>

                        {/* Reader Controls + Actions */}
                        <div className="flex items-center gap-2 shrink-0 flex-wrap">
                          {/* Typography Control Group */}
                          <div className="hidden sm:flex items-center bg-synora-bg border border-synora-border rounded-xl p-0.5 text-[11px] font-medium">
                            <button
                              onClick={() => setReaderFontSize(s => s === 'lg' ? 'base' : 'sm')}
                              className="px-2 py-1 rounded-lg text-synora-text-secondary hover:text-white hover:bg-synora-surface transition-colors"
                              title="Decrease text size"
                            >
                              A-
                            </button>
                            <button
                              onClick={() => setReaderFontSize(s => s === 'sm' ? 'base' : 'lg')}
                              className="px-2 py-1 rounded-lg text-synora-text-secondary hover:text-white hover:bg-synora-surface transition-colors"
                              title="Increase text size"
                            >
                              A+
                            </button>
                            <div className="w-px h-4 bg-synora-border mx-0.5" />
                            <button
                              onClick={() => setReaderFontFamily(f => f === 'sans' ? 'serif' : 'sans')}
                              className={`px-2 py-1 rounded-lg transition-colors ${readerFontFamily === 'serif' ? 'bg-synora-surface text-white' : 'text-synora-text-secondary hover:text-white'}`}
                              title="Toggle Sans / Serif reading font"
                            >
                              {readerFontFamily === 'serif' ? 'Serif' : 'Sans'}
                            </button>
                            <div className="w-px h-4 bg-synora-border mx-0.5" />
                            <button
                              onClick={() => setReaderWide(w => !w)}
                              className={`px-2 py-1 rounded-lg transition-colors ${readerWide ? 'bg-synora-surface text-white' : 'text-synora-text-secondary hover:text-white'}`}
                              title="Toggle Focused vs Wide line width"
                            >
                              {readerWide ? 'Wide' : 'Focus'}
                            </button>
                          </div>

                          <button
                            onClick={() => setShowReaderSidebar(s => !s)}
                            className={`glass-button w-9 h-9 flex items-center justify-center ${showReaderSidebar ? 'border-synora-accent/50 text-synora-accent bg-synora-accent/10' : 'text-synora-text-secondary'}`}
                            title={showReaderSidebar ? 'Hide side panel (zen reading)' : 'Show summary, outline & notes'}
                          >
                            <PanelRight className="w-4 h-4" />
                          </button>

                          <button
                            onClick={() => {
                              setConfirmDialog({
                                isOpen: true,
                                title: 'Delete Document',
                                message: 'Are you sure you want to permanently delete this document? This action cannot be undone and will remove it from your knowledge graph.',
                                onConfirm: async () => {
                                  try {
                                    const res = await fetch(`${import.meta.env.VITE_API_URL || 'http://localhost:3001'}/capture/${selectedArtifact.id}`, {
                                      method: 'DELETE',
                                      headers: { 'Authorization': `Bearer ${token}` }
                                    });
                                    if (res.ok) {
                                      setArtifacts(artifacts.filter((a: any) => a.id !== selectedArtifact.id));
                                      setSelectedArtifact(null);
                                      setArtifactDiagram(null);
                                      fetchKnowledge();
                                      showToast('Document deleted successfully', 'success');
                                    }
                                  } catch (e) {
                                    console.error('Failed to delete', e);
                                    showToast('Failed to delete document', 'error');
                                  }
                                }
                              });
                            }}
                            className="glass-button w-9 h-9 flex items-center justify-center text-red-400 hover:text-red-300 hover:bg-red-500/10 hover:border-red-500/30"
                            title="Delete Document"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                          <button
                            onClick={() => {
                              setSelectedArtifact(null);
                              setArtifactDiagram(null);
                            }}
                            className="glass-button w-9 h-9 flex items-center justify-center text-synora-text-secondary hover:text-white"
                            title="Close reader"
                          >
                            <X className="w-5 h-5" />
                          </button>
                        </div>

                        {/* Persistent Scroll Reading Progress Line */}
                        <div className="absolute bottom-0 left-0 right-0 h-[2px] bg-transparent pointer-events-none">
                          <div
                            className="h-full bg-gradient-to-r from-synora-accent to-emerald-400 transition-all duration-150"
                            style={{ width: `${readerScrollPct}%` }}
                          />
                        </div>
                      </header>

                      {/* 2-Column Editorial Split Body */}
                      <div className={`flex-1 min-h-0 grid grid-cols-1 ${showReaderSidebar ? 'lg:grid-cols-[minmax(0,1fr)_320px] xl:grid-cols-[minmax(0,1fr)_340px]' : ''}`}>
                        {/* Left: Independent Scrollable Reading Canvas */}
                        <div
                          ref={readerScrollRef}
                          onScroll={(e) => {
                            const el = e.currentTarget;
                            const maxScroll = el.scrollHeight - el.clientHeight;
                            setReaderScrollPct(maxScroll > 10 ? Math.min(100, Math.round((el.scrollTop / maxScroll) * 100)) : 0);
                          }}
                          className="relative h-full overflow-y-auto custom-scrollbar px-5 md:px-10 py-6"
                        >
                          <div className={`mx-auto w-full flex flex-col gap-5 pb-20 ${readerWide ? 'max-w-5xl' : 'max-w-[74ch]'}`}>
                            {/* Inline Document Toolbar */}
                            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-synora-border/60">
                              <span className="text-[11px] font-semibold uppercase tracking-wider text-synora-text-secondary flex items-center gap-1.5">
                                <FileText className="w-3.5 h-3.5 text-synora-accent" /> Document
                              </span>
                              <div className="flex flex-wrap items-center gap-1.5">
                                {selectedArtifact.type === 'TEXT' && selectedArtifact.collections?.some((c: any) => c.name === 'Drafts') && (
                                  <button
                                    onClick={() => {
                                      setDraftText(selectedArtifact.content || '');
                                      setDraftTitle(selectedArtifact.title || '');
                                      setActiveDraftId(selectedArtifact.id);
                                      setSelectedArtifact(null);
                                      setActiveTab('CREATE');
                                    }}
                                    className="text-xs px-2.5 py-1.5 bg-blue-500/10 hover:bg-blue-500/20 text-blue-300 border border-blue-500/25 rounded-lg transition-colors flex items-center gap-1.5"
                                  >
                                    <Edit3 className="w-3 h-3" /> Open in Editor
                                  </button>
                                )}
                                <button
                                  onClick={() => handleCopyDocument(selectedArtifact)}
                                  disabled={!selectedArtifact.content?.trim()}
                                  title="Copy full document content to clipboard"
                                  className="text-xs px-2.5 py-1.5 bg-synora-surface hover:bg-synora-bg text-white border border-synora-border rounded-lg transition-colors disabled:opacity-45 disabled:cursor-not-allowed flex items-center gap-1.5"
                                >
                                  {copiedArtifactId === selectedArtifact.id ? (
                                    <><CheckCircle className="w-3 h-3 text-emerald-400" /> Copied</>
                                  ) : (
                                    <><Copy className="w-3 h-3" /> Copy</>
                                  )}
                                </button>
                                <button
                                  onClick={() => handleFormat(selectedArtifact.id)}
                                  disabled={isTaskFormatting || isTaskTranslating}
                                  className="text-xs px-2.5 py-1.5 bg-synora-surface hover:bg-synora-bg text-white border border-synora-border rounded-lg transition-colors disabled:opacity-45 disabled:cursor-not-allowed flex items-center gap-1.5"
                                >
                                  {isTaskFormatting ? <Loader2 className="w-3 h-3 animate-spin" /> : <Wand2 className="w-3 h-3" />}
                                  {isTaskFormatting ? (formatProgress ? `Formatting ${formatProgress.current}/${formatProgress.total}` : 'Formatting...') : 'Format'}
                                </button>
                                <button
                                  onClick={() => handleTranslate(selectedArtifact.id)}
                                  disabled={isTaskTranslating || isTaskFormatting}
                                  className="text-xs px-2.5 py-1.5 bg-synora-accent/15 hover:bg-synora-accent/25 text-synora-accent border border-synora-accent/30 rounded-lg transition-colors disabled:opacity-45 disabled:cursor-not-allowed flex items-center gap-1.5"
                                >
                                  {isTaskTranslating ? <Loader2 className="w-3 h-3 animate-spin" /> : <Globe className="w-3 h-3" />}
                                  {isTaskTranslating ? (translationProgress ? `Translating ${translationProgress.current}/${translationProgress.total}` : 'Translating...') : 'Translate'}
                                </button>
                              </div>
                            </div>

                            {/* Persistent Errors for this document */}
                            {artifactErrors.length > 0 && (
                              <div className="flex flex-col gap-2">
                                {artifactErrors.map((err: any) => (
                                  <div
                                    key={err.id}
                                    role="alert"
                                    className="p-3.5 rounded-xl bg-red-950/70 border border-red-500/40 text-red-100 flex flex-col gap-1.5 select-text"
                                  >
                                    <div className="flex items-center justify-between gap-2">
                                      <span className="text-xs font-bold uppercase tracking-wider text-red-300 flex items-center gap-1.5">
                                        <X className="w-3.5 h-3.5 text-red-400" /> {err.title}
                                      </span>
                                      <div className="flex items-center gap-2 shrink-0">
                                        <span className="text-[10px] text-red-300/70">{new Date(err.timestamp).toLocaleTimeString()}</span>
                                        {onDismissError && (
                                          <button
                                            onClick={() => onDismissError(err.id)}
                                            aria-label="Dismiss error"
                                            title="Dismiss error"
                                            className="p-1 rounded-md text-red-300 hover:text-white hover:bg-red-500/30 transition-colors"
                                          >
                                            <X className="w-3.5 h-3.5" />
                                          </button>
                                        )}
                                      </div>
                                    </div>
                                    <p className="text-xs md:text-sm text-red-100/95 leading-relaxed whitespace-pre-wrap break-words">
                                      {err.message}
                                    </p>
                                  </div>
                                ))}
                              </div>
                            )}

                            {/* Active AI Task Progress Bar (with Cancel) */}
                            {activeArtifactTask && (
                              <div className="p-3.5 rounded-xl bg-synora-accent/10 border border-synora-accent/30 flex flex-col gap-2">
                                <div className="flex items-center justify-between gap-2 text-xs font-bold text-synora-accent">
                                  <span className="flex items-center gap-2 min-w-0">
                                    <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                                    <span className="truncate">{activeArtifactTask.stage}: {activeArtifactTask.message}</span>
                                  </span>
                                  <div className="flex items-center gap-2 shrink-0">
                                    <span className="tabular-nums">{activeArtifactTask.percent ?? 0}%</span>
                                    {onCancelTask && (
                                      <button
                                        onClick={() => onCancelTask(activeArtifactTask)}
                                        disabled={cancellingTaskIds?.has(String(activeArtifactTask.jobId)) || activeArtifactTask.stage === 'Cancelling'}
                                        className="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-red-500/15 text-red-300 border border-red-500/30 hover:bg-red-500/25 hover:text-red-200 transition-colors flex items-center gap-1 disabled:opacity-50"
                                        title="Cancel this AI operation"
                                      >
                                        <X className="w-3 h-3" />
                                        {activeArtifactTask.stage === 'Cancelling' ? 'Stopping...' : 'Cancel'}
                                      </button>
                                    )}
                                  </div>
                                </div>
                                <div className="w-full h-1.5 bg-synora-bg rounded-full overflow-hidden">
                                  <div
                                    className="h-full bg-synora-accent transition-all duration-300 rounded-full"
                                    style={{ width: `${Math.max(4, Math.min(100, activeArtifactTask.percent ?? 5))}%` }}
                                  />
                                </div>
                                {activeArtifactTask.partialContent && (
                                  <details className="mt-1">
                                    <summary className="text-[11px] text-synora-text-secondary cursor-pointer hover:text-white">
                                      Preview translated sections ({activeArtifactTask.current}/{activeArtifactTask.total})
                                    </summary>
                                    <div className="mt-2 p-3 rounded-lg bg-synora-bg/80 border border-synora-border max-h-48 overflow-y-auto text-xs text-white/85 whitespace-pre-wrap">
                                      {activeArtifactTask.partialContent}
                                    </div>
                                  </details>
                                )}
                              </div>
                            )}

                            {/* Generated Visual Diagram (only shown once generated) */}
                            {artifactDiagram && (
                              <div className="rounded-2xl border border-synora-border overflow-hidden bg-synora-surface/50">
                                <div className="flex items-center justify-between px-4 py-2 border-b border-synora-border/70 bg-synora-surface/80">
                                  <span className="text-xs font-semibold text-white flex items-center gap-1.5">
                                    <Workflow className="w-3.5 h-3.5 text-synora-accent" /> Structural Knowledge Map
                                  </span>
                                  <button
                                    onClick={() => setArtifactDiagram(null)}
                                    className="text-[11px] text-synora-text-secondary hover:text-white px-2 py-0.5 rounded-md hover:bg-synora-bg transition-colors"
                                  >
                                    Hide
                                  </button>
                                </div>
                                <div className="h-[380px] w-full">
                                  <DiagramViewer code={artifactDiagram} className="w-full h-full" />
                                </div>
                              </div>
                            )}

                            {/* Actual Reading Body */}
                            {selectedArtifact.content?.trim() ? (
                              <article className={`reader-prose ${fontSizeClass} ${fontFamilyClass} select-text`}>
                                <ReactMarkdown
                                  remarkPlugins={[remarkGfm]}
                                  components={{
                                    h1: ({ children, ...props }) => (
                                      <h1 id={slugifyHeading(headingText(children))} className="scroll-mt-6" {...props}>{children}</h1>
                                    ),
                                    h2: ({ children, ...props }) => (
                                      <h2 id={slugifyHeading(headingText(children))} className="scroll-mt-6" {...props}>{children}</h2>
                                    ),
                                    h3: ({ children, ...props }) => (
                                      <h3 id={slugifyHeading(headingText(children))} className="scroll-mt-6" {...props}>{children}</h3>
                                    ),
                                  }}
                                >
                                  {selectedArtifact.content}
                                </ReactMarkdown>
                              </article>
                            ) : (
                              <div className="rounded-2xl border border-dashed border-synora-border bg-synora-surface/35 py-12 px-6 text-center">
                                <FileText className="w-9 h-9 text-synora-text-secondary/45 mx-auto mb-3" />
                                <p className="text-sm font-medium text-white mb-1">No full text saved for this document</p>
                                <p className="text-xs text-synora-text-secondary max-w-md mx-auto leading-relaxed">
                                  It may still be processing, or it was captured without raw body content. You can still read the AI summary, topics, and notes in the side panel.
                                </p>
                              </div>
                            )}
                          </div>

                          {/* Floating Back to Top Button */}
                          {readerScrollPct > 18 && (
                            <button
                              onClick={() => readerScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' })}
                              className="sticky bottom-4 ml-auto flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-synora-surface border border-synora-border text-xs font-medium text-white shadow-xl hover:border-synora-accent/60 transition-all"
                              title="Scroll back to top"
                            >
                              <ArrowUp className="w-3.5 h-3.5 text-synora-accent" /> Top · {readerScrollPct}%
                            </button>
                          )}
                        </div>

                        {/* Right: Sticky Inspector Rail (Summary, Map, Outline, Topics, Notes) */}
                        {showReaderSidebar && (
                          <aside className="h-full overflow-y-auto custom-scrollbar border-t lg:border-t-0 lg:border-l border-synora-border/80 bg-[#10131b] p-4 flex flex-col gap-4">
                            {/* AI Summary */}
                            <section className="bg-synora-accent/10 border border-synora-accent/25 rounded-2xl p-4">
                              <div className="flex items-center justify-between gap-2 mb-2">
                                <h3 className="text-[11px] font-bold text-synora-accent uppercase tracking-wider flex items-center gap-1.5">
                                  <Sparkles className="w-3.5 h-3.5" /> AI Summary
                                </h3>
                                {!summaryText && (
                                  <button
                                    onClick={() => handleGenerateSummary(selectedArtifact.id)}
                                    disabled={isGeneratingSummary}
                                    className="text-[11px] font-semibold px-2.5 py-1 bg-synora-accent hover:bg-synora-accent-hover text-white rounded-lg transition-colors disabled:opacity-50"
                                  >
                                    {isGeneratingSummary ? 'Generating...' : 'Generate'}
                                  </button>
                                )}
                              </div>
                              {summaryText ? (
                                <p className="text-[13px] leading-relaxed text-white/90">{summaryText}</p>
                              ) : (
                                <p className="text-xs text-synora-text-secondary leading-relaxed">
                                  Generate a concise takeaway to scan this document faster.
                                </p>
                              )}
                            </section>

                            {/* Quick AI Actions */}
                            <section className="bg-synora-surface/60 border border-synora-border/80 rounded-2xl p-3.5 flex flex-col gap-2">
                              <h3 className="text-[11px] font-bold text-synora-text-secondary uppercase tracking-wider mb-0.5">Quick Actions</h3>
                              <button
                                onClick={async () => {
                                  if (isGeneratingDiagram) return;
                                  setIsGeneratingDiagram(true);
                                  const title = selectedArtifact.title || selectedArtifact.sourceUrl || 'Document';
                                  const exec = async (signal?: AbortSignal) => {
                                    const response = await fetchWithAuth(`${import.meta.env.VITE_API_URL || 'http://localhost:3001'}/visuals/diagram`, {
                                      method: 'POST',
                                      headers: { 'Content-Type': 'application/json' },
                                      body: JSON.stringify({ text: selectedArtifact.content || summaryText || '' }),
                                      signal,
                                    });
                                    if (!response.ok) {
                                      const err = await response.json().catch(() => ({}));
                                      throw new Error(err.message || 'Diagram generation failed');
                                    }
                                    const data = await response.json();
                                    setArtifactDiagram(data.diagram);
                                    readerScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
                                  };
                                  if (runTrackedTask) {
                                    await runTrackedTask(
                                      {
                                        taskType: 'DIAGRAM',
                                        artifactId: selectedArtifact.id,
                                        artifactTitle: title,
                                        targetTab: 'KNOWLEDGE',
                                        stage: 'Generating Map',
                                        message: 'Building structural Mermaid knowledge map',
                                        expectedMs: 25_000,
                                        successMessage: `Visual map ready for "${title}"!`,
                                      },
                                      exec,
                                    );
                                  } else {
                                    try { await exec(); } catch (e: any) { showToast(e?.message || 'Diagram generation failed', 'error'); }
                                  }
                                  setIsGeneratingDiagram(false);
                                }}
                                disabled={isGeneratingDiagram}
                                className="w-full py-2 px-3 rounded-xl bg-synora-accent hover:bg-synora-accent-hover text-white text-xs font-semibold flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
                              >
                                {isGeneratingDiagram ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Workflow className="w-3.5 h-3.5" />}
                                {isGeneratingDiagram ? 'Generating Map...' : artifactDiagram ? 'Regenerate Map' : 'Generate Visual Map'}
                              </button>
                              <button
                                onClick={() => {
                                  const label = selectedArtifact.title || 'this document';
                                  setChatQuery(`Explain and summarize the key insights from "${label}".`);
                                  setActiveTab('CHAT');
                                  setSelectedArtifact(null);
                                  setArtifactDiagram(null);
                                }}
                                className="w-full py-2 px-3 rounded-xl bg-synora-bg hover:bg-synora-surface text-white border border-synora-border text-xs font-medium flex items-center justify-center gap-2 transition-colors"
                              >
                                <MessageSquare className="w-3.5 h-3.5 text-synora-accent" /> Ask AI About This
                              </button>
                            </section>

                            {/* Table of Contents (auto-extracted from headings) */}
                            {readerStats.toc.length > 0 && (
                              <section className="bg-synora-surface/40 border border-synora-border/70 rounded-2xl p-3.5">
                                <h3 className="text-[11px] font-bold text-synora-text-secondary uppercase tracking-wider mb-2.5 flex items-center gap-1.5">
                                  <ListIcon className="w-3.5 h-3.5 text-synora-accent" /> Outline
                                </h3>
                                <nav className="flex flex-col gap-0.5 max-h-72 overflow-y-auto custom-scrollbar pr-1">
                                  {readerStats.toc.map((item, idx) => (
                                    <button
                                      key={`${item.id}-${idx}`}
                                      onClick={() => {
                                        const target = readerScrollRef.current?.querySelector(`#${CSS.escape(item.id)}`);
                                        target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                                      }}
                                      className={`shrink-0 block w-full text-left text-xs leading-snug rounded-lg py-1.5 px-2.5 text-synora-text-secondary hover:text-white hover:bg-white/[0.06] transition-colors truncate ${
                                        item.level === 2 ? 'pl-4' : item.level >= 3 ? 'pl-6 text-synora-text-secondary/80' : 'font-semibold text-white/90'
                                      }`}
                                      title={item.text}
                                    >
                                      {item.text}
                                    </button>
                                  ))}
                                </nav>
                              </section>
                            )}

                            {/* Topics */}
                            {Array.isArray(selectedArtifact.topics) && selectedArtifact.topics.length > 0 && (
                              <section className="bg-synora-surface/40 border border-synora-border/70 rounded-2xl p-3.5">
                                <h3 className="text-[11px] font-bold text-synora-text-secondary uppercase tracking-wider mb-2.5 flex items-center gap-1.5">
                                  <Hash className="w-3.5 h-3.5 text-violet-400" /> Topics
                                </h3>
                                <div className="flex flex-wrap gap-1.5">
                                  {selectedArtifact.topics.map((t: any) => (
                                    <span key={t.id} className="bg-violet-500/10 border border-violet-500/25 text-violet-200 px-2.5 py-1 rounded-lg text-[11px] font-medium">
                                      {t.name}
                                    </span>
                                  ))}
                                </div>
                              </section>
                            )}

                            {/* Annotations */}
                            <section className="bg-synora-surface/40 border border-synora-border/70 rounded-2xl p-3.5 flex flex-col gap-3">
                              <h3 className="text-[11px] font-bold text-synora-text-secondary uppercase tracking-wider flex items-center gap-1.5">
                                <Edit3 className="w-3.5 h-3.5 text-synora-accent" /> Notes ({annotations.length})
                              </h3>
                              <div className="flex gap-1.5">
                                <input
                                  type="text"
                                  placeholder="Add a note..."
                                  value={newAnnotation}
                                  onChange={e => setNewAnnotation(e.target.value)}
                                  onKeyDown={async (e) => {
                                    if (e.key === 'Enter' && newAnnotation.trim()) {
                                      const res = await fetch(`${import.meta.env.VITE_API_URL || 'http://localhost:3001'}/annotations/artifact/${selectedArtifact.id}`, {
                                        method: 'POST',
                                        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
                                        body: JSON.stringify({ text: newAnnotation.trim() })
                                      });
                                      if (res.ok) {
                                        const created = await res.json();
                                        setAnnotations([created, ...annotations]);
                                        setNewAnnotation('');
                                      }
                                    }
                                  }}
                                  className="flex-1 min-w-0 bg-synora-bg border border-synora-border rounded-lg px-3 py-1.5 text-xs text-white focus:border-synora-accent outline-none"
                                />
                                <button
                                  onClick={async () => {
                                    if (!newAnnotation.trim()) return;
                                    const res = await fetch(`${import.meta.env.VITE_API_URL || 'http://localhost:3001'}/annotations/artifact/${selectedArtifact.id}`, {
                                      method: 'POST',
                                      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
                                      body: JSON.stringify({ text: newAnnotation.trim() })
                                    });
                                    if (res.ok) {
                                      const created = await res.json();
                                      setAnnotations([created, ...annotations]);
                                      setNewAnnotation('');
                                    }
                                  }}
                                  className="px-3 py-1.5 bg-synora-surface border border-synora-border hover:border-synora-accent text-xs font-medium text-white rounded-lg transition-colors shrink-0"
                                >
                                  Add
                                </button>
                              </div>

                              <div className="space-y-2 max-h-64 overflow-y-auto custom-scrollbar pr-1">
                                {annotations.map((ann: any) => (
                                  <div key={ann.id} className="bg-synora-bg/75 border border-synora-border/80 p-2.5 rounded-xl flex items-start justify-between gap-2 group">
                                    <p className="text-xs leading-relaxed text-white/90 break-words">{ann.text}</p>
                                    <button
                                      onClick={() => {
                                        setConfirmDialog({
                                          isOpen: true,
                                          title: 'Delete Annotation',
                                          message: 'Are you sure you want to delete this annotation?',
                                          onConfirm: async () => {
                                            try {
                                              const res = await fetch(`${import.meta.env.VITE_API_URL || 'http://localhost:3001'}/annotations/${ann.id}`, {
                                                method: 'DELETE',
                                                headers: { 'Authorization': `Bearer ${token}` }
                                              });
                                              if (res.ok) {
                                                setAnnotations(annotations.filter(a => a.id !== ann.id));
                                                showToast('Annotation deleted', 'success');
                                              }
                                            } catch (e) {
                                              console.error('Failed to delete annotation', e);
                                              showToast('Failed to delete annotation', 'error');
                                            }
                                          }
                                        });
                                      }}
                                      className="opacity-0 group-hover:opacity-100 p-1 text-synora-text-secondary hover:text-red-400 transition-all shrink-0"
                                    >
                                      <Trash2 className="w-3 h-3" />
                                    </button>
                                  </div>
                                ))}
                                {annotations.length === 0 && (
                                  <p className="text-[11px] text-synora-text-secondary italic">No notes yet.</p>
                                )}
                              </div>
                            </section>
                          </aside>
                        )}
                      </div>
                    </div>
                    );
                  })()}

                  {/* Delete Collection Confirmation Modal */}
                  {collectionToDelete && (() => {
                    const count = collectionToDelete.artifacts?.length || 0;
                    return (
                      <div
                        className="fixed inset-0 z-[260] flex items-center justify-center bg-black/55 backdrop-blur-md p-4 animate-fade-in"
                        onClick={() => !isDeletingCollection && setCollectionToDelete(null)}
                      >
                        <div
                          onClick={(e) => e.stopPropagation()}
                          className="w-full max-w-md glass-panel !rounded-[28px] p-6 relative"
                        >
                          <div className="flex items-start justify-between gap-3 mb-4">
                            <div className="flex items-center gap-3 min-w-0">
                              <div className="w-10 h-10 rounded-full bg-rose-500/15 border border-rose-400/25 flex items-center justify-center shrink-0">
                                <Trash2 className="w-4 h-4 text-rose-300" />
                              </div>
                              <div className="min-w-0">
                                <h3 className="text-base font-bold text-white truncate">Delete "{collectionToDelete.name}"</h3>
                                <p className="text-xs text-synora-text-secondary tabular-nums">
                                  {count === 0 ? 'Empty collection' : `${count} ${count === 1 ? 'document' : 'documents'} inside`}
                                </p>
                              </div>
                            </div>
                            <button
                              disabled={isDeletingCollection}
                              onClick={() => setCollectionToDelete(null)}
                              className="glass-button w-8 h-8 flex items-center justify-center text-synora-text-secondary hover:text-white shrink-0"
                            >
                              <X className="w-4 h-4" />
                            </button>
                          </div>

                          <p className="text-xs md:text-sm text-synora-text-secondary leading-relaxed mb-5">
                            {count === 0
                              ? 'Remove this empty collection folder from your sidebar?'
                              : 'Choose whether to remove just the collection folder or permanently delete all documents inside it (along with their summaries, flashcards, chunks, and orphaned graph nodes).'}
                          </p>

                          <div className="flex flex-col gap-2">
                            {count > 0 && (
                              <button
                                disabled={isDeletingCollection}
                                onClick={() => handleDeleteCollection(true)}
                                className="w-full rounded-full py-2.5 px-4 text-xs md:text-sm font-semibold bg-gradient-to-r from-rose-500 to-red-600 text-white hover:brightness-110 transition-all shadow-lg shadow-rose-500/25 flex items-center justify-center gap-2 disabled:opacity-50"
                              >
                                {isDeletingCollection ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />}
                                Delete collection & all {count} {count === 1 ? 'document' : 'documents'}
                              </button>
                            )}
                            <button
                              disabled={isDeletingCollection}
                              onClick={() => handleDeleteCollection(false)}
                              className={`w-full rounded-full py-2.5 px-4 text-xs md:text-sm font-medium transition-all flex items-center justify-center gap-2 disabled:opacity-50 ${
                                count === 0
                                  ? 'bg-gradient-to-r from-rose-500 to-red-600 text-white hover:brightness-110 shadow-lg shadow-rose-500/25'
                                  : 'glass-button text-white'
                              }`}
                            >
                              {isDeletingCollection && count === 0 && <Loader2 className="w-4 h-4 animate-spin" />}
                              {count === 0 ? 'Delete Collection' : 'Delete collection only (keep documents)'}
                            </button>
                            <button
                              disabled={isDeletingCollection}
                              onClick={() => setCollectionToDelete(null)}
                              className="w-full rounded-full py-2 text-xs font-medium text-synora-text-secondary hover:text-white transition-colors"
                            >
                              Cancel
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })()}
                </div>
              )}
            </div>
          )}
          
    </>
  );
};