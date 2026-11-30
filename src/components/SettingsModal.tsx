import React, { useEffect, useState } from 'react';
import { X, KeyRound, Check, RotateCcw } from 'lucide-react';
import type { ApiSettings } from '../types';
import { IndexBadge } from './EditorialIllustrations';

interface SettingsModalProps {
  open: boolean;
  settings: ApiSettings;
  envStatus: { gemini: boolean; openRouter: boolean };
  serverModels: { geminiLive: string; geminiFlash: string; decisionModel: string };
  onClose: () => void;
  onSave: (next: ApiSettings) => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  open,
  settings,
  envStatus,
  serverModels,
  onClose,
  onSave,
}) => {
  const [draft, setDraft] = useState<ApiSettings>(settings);

  useEffect(() => {
    setDraft(settings);
  }, [settings, open]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0D1520]/50 backdrop-blur-[2px] p-4">
      <div className="w-full max-w-lg bg-[#FFFFFF] border border-[#0D1520] rounded-[4px] shadow-[6px_6px_0px_#0D1520] overflow-hidden">
        <div className="flex items-center justify-between px-5 py-3.5 bg-[#F7F7F5] border-b border-[#C9D3E0]">
          <div className="flex items-center gap-2">
            <KeyRound className="w-4 h-4 text-[#0D1520]" />
            <h2 className="font-display text-sm font-bold uppercase tracking-wider text-[#0D1520]">
              Model & API Configuration
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-[3px] text-[#0D1520] hover:bg-[#E7F0FF] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 max-h-[78vh] overflow-y-auto">
          <div className="p-3 rounded-[4px] bg-[#F7F7F5] border border-[#C9D3E0] text-xs text-[#334155]">
            Leave fields blank to use your server <code>.env</code> defaults automatically. Any value typed here overrides <code>.env</code> for this browser.
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="flex items-center gap-2 font-display text-xs uppercase tracking-wider text-[#0D1520]">
                <IndexBadge num="01" /> Google AI Studio Key (Live + Flash)
              </label>
              <span
                className={`font-mono text-[10px] font-semibold px-1.5 py-0.5 rounded-[2px] border ${
                  envStatus.gemini || draft.geminiApiKey
                    ? 'bg-[#DCFCE7] border-[#16A34A] text-[#0D1520]'
                    : 'bg-[#FFF0EB] border-[#FF5D22] text-[#0D1520]'
                }`}
              >
                {draft.geminiApiKey ? 'BROWSER KEY SET' : envStatus.gemini ? 'SERVER .ENV SET' : 'NOT SET'}
              </span>
            </div>
            <input
              type="password"
              value={draft.geminiApiKey}
              onChange={(e) => setDraft({ ...draft, geminiApiKey: e.target.value })}
              placeholder={envStatus.gemini ? 'Using .env GEMINI_API_KEY (paste to override)' : 'AIza...'}
              className="w-full px-3 py-2 rounded-[3px] bg-[#F7F7F5] border border-[#C9D3E0] text-[#0D1520] focus:border-[#0D1520] outline-none font-mono text-xs"
            />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
              <div>
                <span className="block font-mono text-[10px] uppercase text-[#334155] mb-1">
                  Live Model (.env: {serverModels.geminiLive})
                </span>
                <input
                  type="text"
                  value={draft.geminiLiveModel}
                  onChange={(e) => setDraft({ ...draft, geminiLiveModel: e.target.value })}
                  placeholder={serverModels.geminiLive}
                  className="w-full px-2.5 py-1.5 rounded-[3px] bg-[#FFFFFF] border border-[#C9D3E0] text-[#0D1520] focus:border-[#0D1520] outline-none font-mono text-[11px]"
                />
              </div>
              <div>
                <span className="block font-mono text-[10px] uppercase text-[#334155] mb-1">
                  Flash Model (.env: {serverModels.geminiFlash})
                </span>
                <input
                  type="text"
                  value={draft.geminiFlashModel}
                  onChange={(e) => setDraft({ ...draft, geminiFlashModel: e.target.value })}
                  placeholder={serverModels.geminiFlash}
                  className="w-full px-2.5 py-1.5 rounded-[3px] bg-[#FFFFFF] border border-[#C9D3E0] text-[#0D1520] focus:border-[#0D1520] outline-none font-mono text-[11px]"
                />
              </div>
            </div>
          </div>

          <div className="space-y-2 pt-2 border-t border-[#C9D3E0]">
            <div className="flex items-center justify-between">
              <label className="flex items-center gap-2 font-display text-xs uppercase tracking-wider text-[#0D1520]">
                <IndexBadge num="02" /> OpenRouter Key (Decision Model Only)
              </label>
              <span
                className={`font-mono text-[10px] font-semibold px-1.5 py-0.5 rounded-[2px] border ${
                  envStatus.openRouter || draft.openRouterApiKey
                    ? 'bg-[#DCFCE7] border-[#16A34A] text-[#0D1520]'
                    : 'bg-[#FFF0EB] border-[#FF5D22] text-[#0D1520]'
                }`}
              >
                {draft.openRouterApiKey ? 'BROWSER KEY SET' : envStatus.openRouter ? 'SERVER .ENV SET' : 'NOT SET'}
              </span>
            </div>
            <input
              type="password"
              value={draft.openRouterApiKey}
              onChange={(e) => setDraft({ ...draft, openRouterApiKey: e.target.value })}
              placeholder={envStatus.openRouter ? 'Using .env OPENROUTER_API_KEY (paste to override)' : 'sk-or-v1-...'}
              className="w-full px-3 py-2 rounded-[3px] bg-[#F7F7F5] border border-[#C9D3E0] text-[#0D1520] focus:border-[#0D1520] outline-none font-mono text-xs"
            />

            <div>
              <span className="block font-mono text-[10px] uppercase text-[#334155] mb-1">
                Decision Model (.env: {serverModels.decisionModel})
              </span>
              <input
                type="text"
                value={draft.decisionModel}
                onChange={(e) => setDraft({ ...draft, decisionModel: e.target.value })}
                placeholder={serverModels.decisionModel}
                className="w-full px-2.5 py-1.5 rounded-[3px] bg-[#FFFFFF] border border-[#C9D3E0] text-[#0D1520] focus:border-[#0D1520] outline-none font-mono text-[11px]"
              />
            </div>
          </div>
        </div>

        <div className="flex items-center justify-between gap-2 px-5 py-3 bg-[#F7F7F5] border-t border-[#C9D3E0]">
          <button
            type="button"
            onClick={() =>
              setDraft({
                geminiApiKey: '',
                openRouterApiKey: '',
                geminiLiveModel: '',
                geminiFlashModel: '',
                decisionModel: '',
              })
            }
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[3px] border border-[#C9D3E0] bg-[#FFFFFF] text-[#0D1520] hover:border-[#0D1520] font-mono text-[10px] uppercase cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" /> Use .env Defaults
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 rounded-[3px] border border-[#C9D3E0] bg-[#FFFFFF] text-[#0D1520] hover:border-[#0D1520] font-mono text-xs uppercase cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => {
                onSave(draft);
                onClose();
              }}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-[3px] border border-[#0D1520] bg-[#0D1520] text-[#FFFFFF] font-mono text-xs font-medium uppercase cursor-pointer hover:bg-[#1E293B]"
            >
              <Check className="w-3.5 h-3.5" /> Save Settings
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
