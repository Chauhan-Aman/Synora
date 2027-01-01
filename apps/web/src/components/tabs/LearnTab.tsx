// @ts-nocheck
import React from 'react';
import { CheckCircle, GraduationCap, Loader2 } from 'lucide-react';

export interface LearnTabProps {
  activeTab: any;
  currentCardIndex: any;
  flashcards: any;
  handleReview: any;
  isFlipped: any;
  isLoadingLearn: any;
  setIsFlipped: any;
}

export const LearnTab: React.FC<LearnTabProps> = ({
  activeTab, currentCardIndex, flashcards, handleReview, isFlipped, isLoadingLearn, setIsFlipped
}) => {
  return (
    <>
      {activeTab === 'LEARN' && (
        <div className="w-full h-full min-h-0 flex flex-col gap-5 overflow-hidden px-1 pt-2 pb-4">
          {/* Floating Header Pill */}
          <div className="glass-panel px-6 py-4 flex flex-wrap items-center justify-between gap-3 shrink-0">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-full bg-gradient-to-br from-indigo-500/30 to-violet-500/20 border border-indigo-400/30 flex items-center justify-center shrink-0">
                <GraduationCap className="w-5 h-5 text-indigo-300" />
              </div>
              <div>
                <h2 className="text-lg md:text-xl font-bold text-white leading-tight">Learn & Review</h2>
                <p className="text-xs text-synora-text-secondary">Spaced-repetition flashcards distilled from your knowledge base.</p>
              </div>
            </div>
            {flashcards.length > 0 && (
              <span className="text-xs font-semibold px-4 py-1.5 rounded-full bg-white/[0.06] border border-white/[0.1] text-indigo-300 tabular-nums">
                {currentCardIndex + 1} / {flashcards.length} due
              </span>
            )}
          </div>

          {isLoadingLearn ? (
            <div className="glass-panel flex flex-col items-center justify-center flex-1 text-synora-text-secondary">
              <Loader2 className="w-9 h-9 animate-spin text-indigo-400 mb-3" />
              <p className="text-sm">Loading your review deck...</p>
            </div>
          ) : flashcards.length === 0 ? (
            <div className="glass-panel flex-1 flex flex-col items-center justify-center text-center px-6 py-12">
              <div className="w-16 h-16 bg-emerald-500/15 border border-emerald-400/25 rounded-full flex items-center justify-center mb-4 shadow-lg shadow-emerald-500/15">
                <CheckCircle className="w-8 h-8 text-emerald-300" />
              </div>
              <h3 className="text-xl font-bold text-white mb-1.5">You're all caught up!</h3>
              <p className="text-sm text-synora-text-secondary max-w-md leading-relaxed">
                No flashcards are due right now. Capture more documents or come back tomorrow for your next review session.
              </p>
            </div>
          ) : (
            <div className="flex-1 min-h-0 flex flex-col items-center justify-center w-full max-w-3xl mx-auto py-1">
              <div className="w-full flex flex-col gap-2 mb-5 px-2 shrink-0">
                <div className="w-full flex justify-between items-center text-xs">
                  <span className="text-synora-text-secondary font-medium">Session Progress</span>
                  <span className="text-indigo-300 font-semibold tabular-nums">
                    {Math.round((currentCardIndex / Math.max(1, flashcards.length)) * 100)}% complete
                  </span>
                </div>
                <div className="w-full bg-white/[0.06] rounded-full h-2 overflow-hidden">
                  <div
                    className="bg-gradient-to-r from-indigo-500 to-violet-500 h-full rounded-full transition-all duration-500 ease-out"
                    style={{ width: `${(currentCardIndex / Math.max(1, flashcards.length)) * 100}%` }}
                  />
                </div>
              </div>

              <div
                className="relative w-full flex-1 max-h-[420px] min-h-[260px] perspective-1000 mb-6 cursor-pointer"
                onClick={() => !isFlipped && setIsFlipped(true)}
              >
                <div className={`w-full h-full transition-transform duration-500 preserve-3d relative ${isFlipped ? 'rotate-y-180' : ''}`}>
                  <div className="absolute inset-0 backface-hidden glass-panel !rounded-[32px] p-8 md:p-10 flex flex-col items-center justify-center text-center hover:border-indigo-400/40 transition-colors">
                    <span className="text-indigo-300 font-bold uppercase tracking-widest text-[11px] px-3 py-1 rounded-full bg-indigo-500/12 border border-indigo-400/20 mb-6 flex items-center gap-1.5">
                      <GraduationCap className="w-3.5 h-3.5" /> Question
                    </span>
                    <h3 className="text-xl md:text-2xl font-medium leading-relaxed text-white max-w-2xl">
                      {flashcards[currentCardIndex]?.question}
                    </h3>
                    <p className="absolute bottom-6 text-synora-text-secondary text-xs">Tap card to reveal answer</p>
                  </div>

                  <div className="absolute inset-0 backface-hidden rotate-y-180 glass-panel !rounded-[32px] !border-emerald-400/30 p-8 md:p-10 flex flex-col items-center justify-center text-center">
                    <span className="text-emerald-300 font-bold uppercase tracking-widest text-[11px] px-3 py-1 rounded-full bg-emerald-500/15 border border-emerald-400/25 mb-6 flex items-center gap-1.5">
                      <CheckCircle className="w-3.5 h-3.5" /> Answer
                    </span>
                    <p className="text-lg md:text-xl font-medium leading-relaxed text-white max-w-2xl">
                      {flashcards[currentCardIndex]?.answer}
                    </p>
                  </div>
                </div>
              </div>

              <div className={`w-full shrink-0 transition-all duration-300 ${isFlipped ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-3 pointer-events-none'}`}>
                <div className="grid grid-cols-4 gap-3">
                  <button onClick={() => handleReview(1)} className="glass-island hover:bg-red-500/20 hover:border-red-400/40 text-red-300 py-3 rounded-full flex flex-col items-center gap-0.5 transition-all hover:-translate-y-0.5">
                    <span className="font-semibold text-sm">Forgot</span>
                    <span className="text-[10px] opacity-70">Soon</span>
                  </button>
                  <button onClick={() => handleReview(3)} className="glass-island hover:bg-orange-500/20 hover:border-orange-400/40 text-orange-300 py-3 rounded-full flex flex-col items-center gap-0.5 transition-all hover:-translate-y-0.5">
                    <span className="font-semibold text-sm">Hard</span>
                    <span className="text-[10px] opacity-70">Later</span>
                  </button>
                  <button onClick={() => handleReview(4)} className="glass-island hover:bg-blue-500/20 hover:border-blue-400/40 text-blue-300 py-3 rounded-full flex flex-col items-center gap-0.5 transition-all hover:-translate-y-0.5">
                    <span className="font-semibold text-sm">Good</span>
                    <span className="text-[10px] opacity-70">Tomorrow</span>
                  </button>
                  <button onClick={() => handleReview(5)} className="glass-island hover:bg-emerald-500/20 hover:border-emerald-400/40 text-emerald-300 py-3 rounded-full flex flex-col items-center gap-0.5 transition-all hover:-translate-y-0.5">
                    <span className="font-semibold text-sm">Easy</span>
                    <span className="text-[10px] opacity-70">Days</span>
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </>
  );
};
