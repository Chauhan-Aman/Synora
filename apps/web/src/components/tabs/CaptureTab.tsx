import React from 'react';
import {
  Link,
  Type,
  Box,
  Mic,
  MicOff,
  Loader2,
  Sparkles,
  CheckCircle,
  FileText,
  BrainCircuit,
  GraduationCap,
  Search,
  ArrowRight,
  Clock,
} from 'lucide-react';

export interface CaptureTabProps {
  inputType: 'URL' | 'TEXT' | 'FILE' | 'VOICE';
  setInputType: React.Dispatch<React.SetStateAction<'URL' | 'TEXT' | 'FILE' | 'VOICE'>>;
  inputValue: string;
  setInputValue: React.Dispatch<React.SetStateAction<string>>;
  selectedFile: File | null;
  setSelectedFile: React.Dispatch<React.SetStateAction<File | null>>;
  isSubmitting: boolean;
  status: 'idle' | 'success' | 'error' | 'loading';
  artifactId: string | null;
  handleCaptureSubmit: (e: React.FormEvent) => Promise<void>;
  isListening: boolean;
  toggleListening: () => void;
  recentArtifacts?: any[];
  onOpenArtifact?: (artifact: any) => void;
  onGoToKnowledge?: () => void;
}

export const CaptureTab: React.FC<CaptureTabProps> = ({
  inputType,
  setInputType,
  inputValue,
  setInputValue,
  selectedFile,
  setSelectedFile,
  isSubmitting,
  status,
  artifactId,
  handleCaptureSubmit,
  isListening,
  toggleListening,
  recentArtifacts = [],
  onOpenArtifact,
  onGoToKnowledge,
}) => {
  const pipelineSteps = [
    { icon: FileText, label: 'Source Extraction', desc: 'Articles, PDFs & YouTube transcripts' },
    { icon: Sparkles, label: 'AI Summary', desc: 'Concise technical takeaway' },
    { icon: BrainCircuit, label: 'Graph Linking', desc: 'Topics, entities & semantic bridges' },
    { icon: GraduationCap, label: 'Flashcards', desc: 'Spaced-repetition review cards' },
    { icon: Search, label: 'Hybrid Search', desc: 'Embeddings & full-text RAG index' },
  ];

  return (
    <div className="w-full h-full min-h-0 overflow-y-auto custom-scrollbar grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_340px] xl:grid-cols-[minmax(0,1fr)_380px] gap-5 pb-4 px-1 pt-2 items-start">
      {/* Left Floating Curved Studio Island */}
      <section className="glass-panel p-6 md:p-8 flex flex-col gap-6 min-w-0 animate-fade-in">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="w-11 h-11 rounded-full bg-gradient-to-br from-indigo-500/30 to-violet-500/20 border border-indigo-400/30 flex items-center justify-center shrink-0 shadow-lg shadow-indigo-500/20">
              <Link className="w-5 h-5 text-indigo-300" />
            </div>
            <div>
              <h2 className="text-xl md:text-2xl font-bold text-white tracking-tight leading-tight">
                Capture Knowledge
              </h2>
              <p className="text-xs md:text-sm text-synora-text-secondary mt-0.5">
                Drop anything in — Synora distills, links, and indexes it automatically.
              </p>
            </div>
          </div>
          {onGoToKnowledge && (
            <button
              onClick={onGoToKnowledge}
              className="glass-button h-9 px-4 text-xs flex items-center gap-1.5 text-white/90"
            >
              Open Library <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* Fluid Pill Mode Switcher */}
        <div className="flex flex-wrap items-center gap-1.5 bg-black/25 p-1.5 rounded-full border border-white/[0.06] w-fit">
          {([
            { id: 'URL', label: 'URL / YouTube', icon: Link },
            { id: 'TEXT', label: 'Raw Text', icon: Type },
            { id: 'FILE', label: 'File Upload', icon: Box },
            { id: 'VOICE', label: 'Voice Note', icon: Mic },
          ] as const).map(({ id, label, icon: Icon }) => {
            const active = inputType === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setInputType(id)}
                className={`flex items-center gap-2 py-2 px-4 rounded-full text-xs md:text-sm font-medium transition-all duration-300 ${
                  active
                    ? id === 'VOICE'
                      ? 'bg-gradient-to-r from-rose-500/80 to-red-500/80 text-white shadow-lg shadow-red-500/25'
                      : 'bg-gradient-to-r from-indigo-500 to-violet-500 text-white shadow-lg shadow-indigo-500/30'
                    : 'text-synora-text-secondary hover:text-white hover:bg-white/[0.05]'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span>{label}</span>
              </button>
            );
          })}
        </div>

        <form onSubmit={handleCaptureSubmit} className="flex flex-col gap-5">
          {inputType === 'URL' ? (
            <div className="flex flex-col gap-3">
              <div className="relative flex flex-col sm:flex-row sm:items-center gap-2.5 p-2 rounded-[26px] sm:rounded-full bg-black/30 border border-white/[0.09] focus-within:border-indigo-400/60 focus-within:ring-4 focus-within:ring-indigo-500/15 transition-all">
                <input
                  type="url"
                  placeholder="Paste an article or YouTube link..."
                  className="flex-1 bg-transparent border-0 outline-none px-4 py-2.5 text-sm md:text-[15px] text-white placeholder:text-synora-text-secondary/65 min-w-0"
                  value={inputValue}
                  onChange={(e) => setInputValue(e.target.value)}
                  disabled={isSubmitting}
                  required
                />
                <button
                  type="submit"
                  disabled={isSubmitting || !inputValue.trim()}
                  className="btn-primary py-2.5 px-6 text-sm flex items-center justify-center gap-2 shrink-0"
                >
                  {isSubmitting ? <><Loader2 className="w-4 h-4 animate-spin" /> Capturing...</> : <><Sparkles className="w-4 h-4" /> Capture</>}
                </button>
              </div>
              <p className="text-xs text-synora-text-secondary pl-4">
                YouTube video titles and transcripts are fetched and summarized automatically.
              </p>
            </div>
          ) : inputType === 'TEXT' ? (
            <div className="flex flex-col gap-4">
              <textarea
                placeholder="Paste your lecture notes, article text, or ideas here..."
                className="glass-input !rounded-[24px] min-h-[220px] resize-y text-sm md:text-[15px] leading-relaxed p-5"
                value={inputValue}
                onChange={(e) => setInputValue(e.target.value)}
                disabled={isSubmitting}
                required
              />
              <div className="flex flex-wrap items-center justify-between gap-3 px-1">
                <span className="text-xs text-synora-text-secondary tabular-nums">
                  Markdown supported • {inputValue.trim() ? `${inputValue.trim().split(/\s+/).length} words` : '0 words'}
                </span>
                <button
                  type="submit"
                  disabled={isSubmitting || !inputValue.trim()}
                  className="btn-primary py-2.5 px-7 text-sm flex items-center justify-center gap-2"
                >
                  {isSubmitting ? <><Loader2 className="w-4 h-4 animate-spin" /> Processing...</> : <><Sparkles className="w-4 h-4" /> Send to Synora</>}
                </button>
              </div>
            </div>
          ) : inputType === 'FILE' ? (
            <div className="flex flex-col gap-4">
              <div className="rounded-[28px] bg-black/25 border-2 border-dashed border-white/[0.12] hover:border-indigo-400/50 hover:bg-indigo-500/[0.04] p-10 flex flex-col items-center justify-center min-h-[220px] transition-all relative cursor-pointer group">
                <input
                  type="file"
                  accept=".pdf,image/*"
                  className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                  onChange={(e) => setSelectedFile(e.target.files?.[0] || null)}
                  disabled={isSubmitting}
                  required
                />
                <div className="w-14 h-14 rounded-full bg-indigo-500/15 border border-indigo-400/25 flex items-center justify-center mb-3 group-hover:scale-110 transition-transform pointer-events-none shadow-lg shadow-indigo-500/15">
                  <Box className="w-6 h-6 text-indigo-300" />
                </div>
                <p className="font-semibold text-sm md:text-base text-white pointer-events-none">
                  {selectedFile ? selectedFile.name : 'Drop a PDF or image here'}
                </p>
                <p className="text-xs text-synora-text-secondary mt-1 pointer-events-none">
                  Supports PDF, PNG, JPG, and WEBP
                </p>
              </div>
              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={isSubmitting || !selectedFile}
                  className="btn-primary py-2.5 px-7 text-sm flex items-center justify-center gap-2"
                >
                  {isSubmitting ? <><Loader2 className="w-4 h-4 animate-spin" /> Uploading...</> : <><Sparkles className="w-4 h-4" /> Send to Synora</>}
                </button>
              </div>
            </div>
          ) : (
            <div className="flex flex-col gap-4">
              <div className="rounded-[28px] bg-black/25 p-10 flex flex-col items-center justify-center min-h-[220px] relative overflow-hidden">
                <div className={`w-24 h-24 rounded-full flex items-center justify-center transition-all ${isListening ? 'bg-red-500/15 ring-8 ring-red-500/10' : 'bg-white/[0.03]'}`}>
                  <button
                    type="button"
                    onClick={toggleListening}
                    className={`w-16 h-16 rounded-full flex items-center justify-center transition-all shadow-xl ${
                      isListening
                        ? 'bg-gradient-to-br from-rose-500 to-red-600 text-white animate-pulse shadow-red-500/40'
                        : 'bg-gradient-to-br from-indigo-500/30 to-violet-500/30 hover:from-indigo-500 hover:to-violet-500 border border-white/15 text-white'
                    }`}
                  >
                    {isListening ? <MicOff className="w-7 h-7" /> : <Mic className="w-7 h-7" />}
                  </button>
                </div>
                <p className="mt-4 text-sm font-medium text-white">
                  {isListening ? 'Listening... tap to stop' : 'Tap to record a voice note'}
                </p>
                {inputValue && (
                  <div className="mt-4 w-full p-4 rounded-2xl bg-black/35 text-sm text-white/90 break-words max-h-36 overflow-y-auto custom-scrollbar">
                    {inputValue}
                  </div>
                )}
              </div>
              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={isSubmitting || !inputValue.trim()}
                  className="btn-primary py-2.5 px-7 text-sm flex items-center justify-center gap-2"
                >
                  {isSubmitting ? <><Loader2 className="w-4 h-4 animate-spin" /> Processing...</> : <><Sparkles className="w-4 h-4" /> Send to Synora</>}
                </button>
              </div>
            </div>
          )}
        </form>

        {status === 'success' && (
          <div className="p-4 rounded-[22px] bg-emerald-500/10 border border-emerald-400/25 flex items-center justify-between gap-3 animate-fade-in">
            <div className="flex items-center gap-3 text-emerald-300">
              <div className="w-9 h-9 rounded-full bg-emerald-500/20 flex items-center justify-center shrink-0">
                <CheckCircle className="w-5 h-5" />
              </div>
              <div>
                <p className="font-semibold text-sm text-emerald-200">Captured & queued</p>
                <p className="text-xs opacity-80">
                  AI extraction and indexing are running{artifactId ? ` · ID ${artifactId.split('-')[0]}` : ''}.
                </p>
              </div>
            </div>
            {onGoToKnowledge && (
              <button
                onClick={onGoToKnowledge}
                className="rounded-full text-xs font-semibold px-4 py-1.5 bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-100 border border-emerald-400/30 whitespace-nowrap transition-colors"
              >
                View Library
              </button>
            )}
          </div>
        )}
      </section>

      {/* Right Floating Curved Context Islands */}
      <aside className="flex flex-col gap-5 min-w-0 animate-fade-in">
        <div className="glass-panel p-5">
          <h3 className="text-[11px] font-bold uppercase tracking-widest text-synora-text-secondary/80 mb-3.5 px-1">
            What Happens Next
          </h3>
          <div className="space-y-3">
            {pipelineSteps.map(({ icon: Icon, label, desc }) => (
              <div key={label} className="flex items-center gap-3 px-1">
                <div className="w-8 h-8 rounded-full bg-indigo-500/12 border border-indigo-400/20 flex items-center justify-center shrink-0">
                  <Icon className="w-3.5 h-3.5 text-indigo-300" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-white">{label}</p>
                  <p className="text-[11px] text-synora-text-secondary leading-snug">{desc}</p>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="glass-panel p-5 flex flex-col gap-3">
          <div className="flex items-center justify-between px-1">
            <h3 className="text-[11px] font-bold uppercase tracking-widest text-synora-text-secondary/80 flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 text-indigo-300" /> Recent Captures
            </h3>
            {onGoToKnowledge && (
              <button
                onClick={onGoToKnowledge}
                className="text-[11px] font-medium text-indigo-300 hover:text-indigo-200 transition-colors"
              >
                View all
              </button>
            )}
          </div>
          {recentArtifacts.length === 0 ? (
            <p className="text-xs text-synora-text-secondary italic px-1">Your recent captures will appear here.</p>
          ) : (
            <div className="flex flex-col gap-2">
              {recentArtifacts.map((art: any) => (
                <button
                  key={art.id}
                  onClick={() => onOpenArtifact?.(art)}
                  className="glass-card w-full text-left px-4 py-3 !rounded-[18px] group"
                >
                  <div className="flex items-center justify-between gap-2 mb-0.5">
                    <span className="text-[10px] font-bold uppercase tracking-wide text-indigo-300">
                      {art.type === 'WEB_SEARCH' ? 'WEB' : art.type}
                    </span>
                    <span className="text-[10px] text-synora-text-secondary tabular-nums">
                      {new Date(art.createdAt).toLocaleDateString()}
                    </span>
                  </div>
                  <p className="text-xs font-medium text-white truncate group-hover:text-indigo-200 transition-colors">
                    {art.title || art.sourceUrl || 'Processing Document...'}
                  </p>
                </button>
              ))}
            </div>
          )}
        </div>
      </aside>
    </div>
  );
};
