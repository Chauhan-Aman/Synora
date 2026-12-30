// @ts-nocheck
import React from 'react';
import {
  BrainCircuit,
  CheckCircle,
  Key,
  Loader2,
  LogOut,
  Settings,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';

export interface SettingsModalProps {
  fetchWithAuth: any;
  handleLogout: any;
  isSavingPreferences: any;
  isSettingsOpen: any;
  modelConfig: any;
  setIsSavingPreferences: any;
  setIsSettingsOpen: any;
  setModelConfig: any;
  setUserPreferences: any;
  userPreferences: any;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  fetchWithAuth,
  handleLogout,
  isSavingPreferences,
  isSettingsOpen,
  modelConfig,
  setIsSavingPreferences,
  setIsSettingsOpen,
  setModelConfig,
  setUserPreferences,
  userPreferences,
}) => {
  const [wipeConfirmText, setWipeConfirmText] = React.useState('');
  const [isWiping, setIsWiping] = React.useState(false);

  return (
    <>
      {isSettingsOpen && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center bg-black/55 backdrop-blur-md p-4 md:p-6 animate-fade-in"
          onClick={() => setIsSettingsOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="max-w-3xl w-full mx-auto glass-panel !rounded-[32px] p-6 md:p-8 relative max-h-[90vh] flex flex-col overflow-hidden"
          >
            {/* Subtle top ambient glow */}
            <div className="absolute -top-24 left-1/2 -translate-x-1/2 w-[360px] h-[160px] bg-indigo-500/20 blur-[90px] rounded-full pointer-events-none" />

            {/* Header */}
            <div className="relative flex items-center justify-between gap-4 mb-6 pb-4 border-b border-white/[0.07] shrink-0">
              <div className="flex items-center gap-3.5 min-w-0">
                <div className="w-11 h-11 rounded-full bg-gradient-to-br from-indigo-500/30 to-violet-500/20 border border-indigo-400/30 flex items-center justify-center shrink-0 shadow-lg shadow-indigo-500/20">
                  <Settings className="w-5 h-5 text-indigo-300" />
                </div>
                <div>
                  <h2 className="text-xl md:text-2xl font-bold text-white tracking-tight leading-tight">
                    Settings & Configuration
                  </h2>
                  <p className="text-xs text-synora-text-secondary mt-0.5">
                    Tune your local AI models, behavior, and workspace preferences.
                  </p>
                </div>
              </div>
              <button
                onClick={() => setIsSettingsOpen(false)}
                className="glass-button w-9 h-9 flex items-center justify-center text-synora-text-secondary hover:text-white shrink-0"
                title="Close settings"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Scrollable Body */}
            <div className="relative space-y-5 overflow-y-auto custom-scrollbar pr-1.5 pb-2 flex-1 min-h-0">
              {/* Model Selection */}
              <section className="rounded-[24px] bg-white/[0.032] border border-white/[0.07] p-5 md:p-6">
                <div className="flex items-center gap-2.5 mb-2">
                  <div className="w-8 h-8 rounded-full bg-indigo-500/15 border border-indigo-400/25 flex items-center justify-center shrink-0">
                    <BrainCircuit className="w-4 h-4 text-indigo-300" />
                  </div>
                  <h3 className="text-base font-semibold text-white">Synora Model</h3>
                </div>
                <p className="text-xs md:text-sm text-synora-text-secondary leading-relaxed mb-4">
                  Choose which Ollama model Synora uses for extraction, charting, and drafting. Ensure you have run{' '}
                  <code className="bg-black/35 border border-white/[0.08] px-2 py-0.5 rounded-full text-[11px] text-indigo-300">
                    ollama pull &lt;model&gt;
                  </code>{' '}
                  before selecting it here.
                </p>
                <select
                  value={modelConfig}
                  onChange={(e) => setModelConfig(e.target.value)}
                  className="glass-input !rounded-full px-5 py-3 text-sm cursor-pointer"
                >
                  <option value="auto" className="bg-[#121622] text-white">Auto (Task-based Selection) - Recommended</option>
                  <option value="llama3.1" className="bg-[#121622] text-white">llama3.1 (Llama 3.1 8B Instruct)</option>
                  <option value="llama3.2" className="bg-[#121622] text-white">llama3.2 (Fast & Lightweight)</option>
                  <option value="deepseek-coder-v2" className="bg-[#121622] text-white">deepseek-coder-v2 (Coding & Technical)</option>
                  <option value="gemma2" className="bg-[#121622] text-white">gemma2 (Creative & Drafting)</option>
                  <option value="qwen2.5" className="bg-[#121622] text-white">qwen2.5 (Multilingual)</option>
                </select>
              </section>

              {/* AI Personality & Instructions */}
              <section className="rounded-[24px] bg-white/[0.032] border border-white/[0.07] p-5 md:p-6">
                <div className="flex items-center gap-2.5 mb-2">
                  <div className="w-8 h-8 rounded-full bg-violet-500/15 border border-violet-400/25 flex items-center justify-center shrink-0">
                    <Sparkles className="w-4 h-4 text-violet-300" />
                  </div>
                  <h3 className="text-base font-semibold text-white">AI Personality & Custom Instructions</h3>
                </div>
                <p className="text-xs md:text-sm text-synora-text-secondary leading-relaxed mb-4">
                  Tell Synora how you want it to think and respond (e.g. concise bullet points, preferred language, extraction focus).
                </p>
                <textarea
                  className="glass-input !rounded-[20px] text-sm leading-relaxed p-4 min-h-[168px] resize-y custom-scrollbar"
                  placeholder="Enter your custom instructions here..."
                  value={userPreferences}
                  onChange={(e) => setUserPreferences(e.target.value)}
                />
                <div className="flex justify-end mt-4">
                  <button
                    disabled={isSavingPreferences}
                    onClick={async () => {
                      setIsSavingPreferences(true);
                      try {
                        await fetchWithAuth(`${import.meta.env.VITE_API_URL || 'http://localhost:3001'}/auth/profile`, {
                          method: 'PUT',
                          headers: { 'Content-Type': 'application/json' },
                          body: JSON.stringify({ preferences: userPreferences }),
                        });
                        setIsSettingsOpen(false);
                      } catch (e) {
                        console.error(e);
                      } finally {
                        setIsSavingPreferences(false);
                      }
                    }}
                    className="btn-primary py-2.5 px-6 text-xs md:text-sm flex items-center gap-2"
                  >
                    {isSavingPreferences ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle className="w-4 h-4" />}
                    {isSavingPreferences ? 'Saving...' : 'Save Preferences'}
                  </button>
                </div>
              </section>

              {/* Account */}
              <section className="rounded-[24px] bg-white/[0.032] border border-white/[0.07] p-5 md:p-6 flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded-full bg-emerald-500/15 border border-emerald-400/25 flex items-center justify-center shrink-0">
                    <Key className="w-4 h-4 text-emerald-300" />
                  </div>
                  <div>
                    <h3 className="text-sm font-semibold text-white">Account Active</h3>
                    <p className="text-xs text-synora-text-secondary">Your knowledge graph is synced and secure.</p>
                  </div>
                </div>
                <button
                  onClick={handleLogout}
                  className="rounded-full px-5 py-2 border border-rose-400/35 bg-rose-500/10 text-rose-300 hover:bg-rose-500/20 hover:text-rose-200 transition-all text-xs font-semibold flex items-center gap-1.5"
                >
                  <LogOut className="w-3.5 h-3.5" /> Log Out
                </button>
              </section>

              {/* Danger Zone — compact */}
              <section className="rounded-[20px] bg-rose-500/[0.06] border border-rose-400/20 px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-7 h-7 rounded-full bg-rose-500/15 border border-rose-400/25 flex items-center justify-center shrink-0">
                    <Trash2 className="w-3.5 h-3.5 text-rose-300" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-xs font-semibold text-rose-300">Danger Zone</h3>
                    <p className="text-[11px] text-rose-200/70 truncate">
                      Permanently wipe all artifacts, topics, chunks & insights.
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <input
                    type="text"
                    value={wipeConfirmText}
                    onChange={(e) => setWipeConfirmText(e.target.value)}
                    className="w-28 h-8 rounded-full bg-black/35 border border-white/[0.1] px-3 text-xs text-white placeholder:text-synora-text-secondary/60 outline-none focus:border-rose-400/70 transition-colors"
                    placeholder="Type DELETE"
                  />
                  <button
                    disabled={wipeConfirmText.trim() !== 'DELETE' || isWiping}
                    onClick={async () => {
                      setIsWiping(true);
                      try {
                        await fetchWithAuth(`${import.meta.env.VITE_API_URL || 'http://localhost:3001'}/knowledge/wipe`, {
                          method: 'DELETE',
                        });
                        window.location.reload();
                      } catch (e) {
                        console.error(e);
                        setIsWiping(false);
                      }
                    }}
                    className={`h-8 rounded-full px-4 font-semibold transition-all text-xs flex items-center justify-center gap-1.5 shrink-0 ${
                      wipeConfirmText.trim() !== 'DELETE'
                        ? 'bg-white/[0.06] text-synora-text-secondary cursor-not-allowed opacity-50'
                        : 'bg-gradient-to-r from-rose-500 to-red-600 text-white hover:brightness-110 shadow-md shadow-rose-500/30'
                    }`}
                  >
                    {isWiping ? <Loader2 className="w-3 h-3 animate-spin" /> : 'Wipe'}
                  </button>
                </div>
              </section>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
