import React, { useState } from 'react';
import {
  AlignLeft,
  CalendarClock,
  Check,
  Clock,
  DollarSign,
  Eye,
  EyeOff,
  MonitorPlay,
  Pencil,
  Sparkles,
  Trash2,
  Type,
  X,
} from 'lucide-react';
import { DailySpecial } from '../types';
import { MediaAsset } from './MediaAsset';
import { MediaDropzone, UploadedMediaResult } from './MediaDropzone';
import { saveMediaFile } from '../utils/storage';

interface SpecialsManagerProps {
  specials: DailySpecial[];
  onChange: (next: DailySpecial[]) => void;
  onPreviewSpecials: (openEmulator?: boolean) => void;
}

const clampReturnTimerSec = (value: unknown): number => {
  const num = Math.round(Number(value));
  if (!Number.isFinite(num)) return 15;
  return Math.min(300, Math.max(3, num));
};

export const SpecialsManager: React.FC<SpecialsManagerProps> = ({
  specials,
  onChange,
  onPreviewSpecials,
}) => {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<Partial<DailySpecial>>({});
  const [dragTargetId, setDragTargetId] = useState<string | null>(null);
  const [defaultReturnTimerSec, setDefaultReturnTimerSec] = useState<number>(15);

  const handleUploadNewSpecial = (results: UploadedMediaResult[]) => {
    const returnTimerSec = clampReturnTimerSec(defaultReturnTimerSec);
    const created: DailySpecial[] = results.map((res, idx) => {
      const cleanTitle = res.fileName.replace(/\.[^/.]+$/, '').replace(/[_-]+/g, ' ');
      return {
        id: `spec-${Date.now()}-${idx}`,
        title: cleanTitle.charAt(0).toUpperCase() + cleanTitle.slice(1) || 'Chef Daily Special',
        description: 'Prepared fresh today in limited quantities. Ask your server for pairing suggestions.',
        specialPrice: 18.0,
        regularPrice: 23.0,
        windowLabel: 'Today Only · While Supplies Last',
        mediaUrl: res.mediaUrl,
        mediaKind: res.mediaKind,
        mediaAssetId: res.mediaAssetId,
        active: true,
        returnTimerSec,
      };
    });

    onChange([...created, ...specials]);
    if (created.length === 1) {
      setEditingId(created[0].id);
      setDraft(created[0]);
      onPreviewSpecials(false);
    }
  };

  const handleReplaceMediaDrop = async (e: React.DragEvent, specialId: string) => {
    e.preventDefault();
    e.stopPropagation();
    setDragTargetId(null);
    const file = e.dataTransfer.files?.[0];
    if (!file) return;
    const isImage = file.type.startsWith('image/');
    const isVideo = file.type.startsWith('video/');
    if (!isImage && !isVideo) return;

    const saved = await saveMediaFile(file);
    onChange(
      specials.map((s) =>
        s.id === specialId
          ? {
              ...s,
              mediaUrl: saved.objectUrl,
              mediaKind: isVideo ? 'video' : 'image',
              mediaAssetId: saved.assetId,
            }
          : s
      )
    );
    onPreviewSpecials(false);
  };

  const startEdit = (special: DailySpecial) => {
    setEditingId(special.id);
    setDraft({
      ...special,
      returnTimerSec: special.returnTimerSec ?? 15,
    });
  };

  const saveEdit = () => {
    if (!editingId) return;
    onChange(
      specials.map((s) =>
        s.id === editingId
          ? {
              ...s,
              title: draft.title?.trim() || s.title,
              description: draft.description?.trim() || '',
              specialPrice: Math.max(0, Number(draft.specialPrice) || 0),
              regularPrice:
                draft.regularPrice !== undefined && Number(draft.regularPrice) > 0
                  ? Number(draft.regularPrice)
                  : undefined,
              windowLabel: draft.windowLabel?.trim() || 'Today Only',
              returnTimerSec: clampReturnTimerSec(
                draft.returnTimerSec ?? s.returnTimerSec ?? 15
              ),
            }
          : s
      )
    );
    setEditingId(null);
    setDraft({});
  };

  const toggleActive = (id: string) => {
    onChange(specials.map((s) => (s.id === id ? { ...s, active: !s.active } : s)));
  };

  const removeSpecial = (id: string) => {
    onChange(specials.filter((s) => s.id !== id));
    if (editingId === id) setEditingId(null);
  };

  const activeCount = specials.filter((s) => s.active).length;

  return (
    <div className="space-y-5">
      {/* Header Card */}
      <div className="rounded-[24px] border border-white/90 bg-white px-5 py-4.5 shadow-[0_6px_24px_rgba(15,23,42,0.05)] flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-lg sm:text-xl font-display font-semibold tracking-tight text-slate-900">
            Daily Specials
          </h2>
          <p className="text-xs text-slate-500 mt-1 leading-relaxed">
            Highlight limited-run plates and drink pairings with pricing, availability windows, and full-screen return timers.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <span className="text-xs font-semibold text-emerald-700 tabular-nums">
            {activeCount} featured today
          </span>
          <button
            type="button"
            onClick={() => onPreviewSpecials(true)}
            className="min-h-[42px] inline-flex items-center gap-2 rounded-2xl border border-slate-200/90 bg-white px-4 py-2 text-xs font-semibold text-[#008b96] shadow-[0_2px_10px_rgba(15,23,42,0.05)] hover:bg-[#ecfeff] hover:border-[#00a8b5]/40 transition-all whitespace-nowrap shrink-0"
          >
            <MonitorPlay className="w-4 h-4" aria-hidden="true" />
            Open Specials View
          </button>
        </div>
      </div>

      {/* Default Full-Screen Return Timer + Upload Dropzone */}
      <div className="space-y-4">
        <div className="rounded-[24px] border border-white/90 bg-white px-5 py-4 shadow-[0_6px_24px_rgba(15,23,42,0.05)] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-3.5 min-w-0">
            <div className="w-10 h-10 rounded-2xl bg-[#ecfeff] border border-[#00a8b5]/20 flex items-center justify-center shrink-0">
              <Clock className="w-5 h-5 text-[#008b96]" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <label
                htmlFor="default-special-return-timer"
                className="block text-[13px] font-display font-semibold text-slate-900"
              >
                Full-Screen Return Timer (new promos)
              </label>
              <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
                When guests tap a special thumbnail, it opens full screen and returns automatically after this many seconds (3–300s).
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <input
              id="default-special-return-timer"
              type="number"
              min={3}
              max={300}
              step={1}
              value={defaultReturnTimerSec}
              onChange={(e) => setDefaultReturnTimerSec(Number(e.target.value))}
              onBlur={() => setDefaultReturnTimerSec(clampReturnTimerSec(defaultReturnTimerSec))}
              className="w-20 rounded-2xl border border-slate-200/80 bg-[#f8fafc] px-3 py-2 text-sm text-slate-900 font-mono font-semibold tabular-nums text-right focus:border-[#00a8b5] focus:bg-white focus:ring-2 focus:ring-[#00a8b5]/15 focus:outline-none transition-all"
            />
            <span className="text-xs font-medium text-slate-500">sec</span>
          </div>
        </div>

        <MediaDropzone
          onUpload={handleUploadNewSpecial}
          acceptVideo
          multiple
          title="Drag and drop a dish photo or clip to add a Daily Special"
          subtitle="JPG, PNG, WebP, MP4, WebM"
        />
      </div>

      {/* Specials List */}
      {specials.length === 0 ? (
        <div className="rounded-[24px] border border-white/90 bg-white px-6 py-12 text-center shadow-[0_6px_24px_rgba(15,23,42,0.05)]">
          <div className="w-12 h-12 rounded-2xl bg-[#ecfeff] border border-[#00a8b5]/20 flex items-center justify-center mx-auto mb-3">
            <Sparkles className="w-6 h-6 text-[#008b96]" aria-hidden="true" />
          </div>
          <p className="text-base font-display font-semibold text-slate-900">
            No daily specials scheduled
          </p>
          <p className="text-xs text-slate-500 mt-1.5 max-w-sm mx-auto leading-relaxed">
            Drop an image or video above to publish today’s kitchen or bar feature.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {specials.map((special) => {
            const isEditing = editingId === special.id;
            const isDragTarget = dragTargetId === special.id;

            return (
              <div
                key={special.id}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragTargetId(special.id);
                }}
                onDragLeave={() => setDragTargetId(null)}
                onDrop={(e) => void handleReplaceMediaDrop(e, special.id)}
                className={`rounded-2xl border p-4 transition-all ${
                  isDragTarget
                    ? 'border-[#00a8b5] bg-[#ecfeff]/60 ring-2 ring-[#00a8b5]/20'
                    : special.active
                      ? 'border-slate-200/80 bg-white shadow-[0_2px_12px_rgba(15,23,42,0.04)] hover:border-slate-300/90'
                      : 'border-slate-200/70 bg-slate-50/90'
                }`}
              >
                <div className="flex flex-col sm:flex-row gap-4">
                  <div className="relative w-full sm:w-40 aspect-[4/3] rounded-2xl overflow-hidden bg-slate-950 shrink-0 border border-slate-200/80 flex items-center justify-center">
                    <MediaAsset
                      src={special.mediaUrl}
                      assetId={special.mediaAssetId}
                      kind={special.mediaKind}
                      alt={special.title}
                      fit="contain"
                    />
                    {!special.active && (
                      <div className="absolute inset-0 bg-slate-950/60 flex items-center justify-center">
                        <span className="text-xs font-semibold text-white">Hidden</span>
                      </div>
                    )}
                  </div>

                  <div className="flex-1 min-w-0">
                    {isEditing ? (
                      <div className="space-y-3.5">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div>
                            <label className="block text-xs font-medium text-slate-600 mb-1">
                              Special Name
                            </label>
                            <div className="flex items-center gap-2.5 rounded-2xl border border-slate-200/80 bg-[#f8fafc] px-3 py-2 focus-within:border-[#00a8b5] focus-within:bg-white focus-within:ring-2 focus-within:ring-[#00a8b5]/15 transition-all">
                              <Type className="w-4 h-4 text-[#008b96] shrink-0" aria-hidden="true" />
                              <input
                                type="text"
                                value={draft.title ?? ''}
                                onChange={(e) => setDraft({ ...draft, title: e.target.value })}
                                className="w-full bg-transparent text-sm font-medium text-slate-900 focus:outline-none"
                              />
                            </div>
                          </div>
                          <div>
                            <label className="block text-xs font-medium text-slate-600 mb-1">
                              Availability Window
                            </label>
                            <div className="flex items-center gap-2.5 rounded-2xl border border-slate-200/80 bg-[#f8fafc] px-3 py-2 focus-within:border-[#00a8b5] focus-within:bg-white focus-within:ring-2 focus-within:ring-[#00a8b5]/15 transition-all">
                              <CalendarClock className="w-4 h-4 text-[#008b96] shrink-0" aria-hidden="true" />
                              <input
                                type="text"
                                value={draft.windowLabel ?? ''}
                                onChange={(e) => setDraft({ ...draft, windowLabel: e.target.value })}
                                className="w-full bg-transparent text-sm text-slate-900 focus:outline-none"
                              />
                            </div>
                          </div>
                        </div>

                        <div>
                          <label className="block text-xs font-medium text-slate-600 mb-1">
                            Description
                          </label>
                          <div className="flex items-center gap-2.5 rounded-2xl border border-slate-200/80 bg-[#f8fafc] px-3 py-2 focus-within:border-[#00a8b5] focus-within:bg-white focus-within:ring-2 focus-within:ring-[#00a8b5]/15 transition-all">
                            <AlignLeft className="w-4 h-4 text-[#008b96] shrink-0" aria-hidden="true" />
                            <input
                              type="text"
                              value={draft.description ?? ''}
                              onChange={(e) => setDraft({ ...draft, description: e.target.value })}
                              className="w-full bg-transparent text-sm text-slate-900 focus:outline-none"
                            />
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                          <div>
                            <label className="block text-xs font-medium text-slate-600 mb-1">
                              Special Price ($)
                            </label>
                            <div className="flex items-center gap-2 rounded-2xl border border-slate-200/80 bg-[#f8fafc] px-3 py-2 focus-within:border-[#00a8b5] focus-within:bg-white focus-within:ring-2 focus-within:ring-[#00a8b5]/15 transition-all">
                              <DollarSign className="w-4 h-4 text-[#008b96] shrink-0" aria-hidden="true" />
                              <input
                                type="number"
                                step="0.5"
                                min="0"
                                value={draft.specialPrice ?? 0}
                                onChange={(e) =>
                                  setDraft({ ...draft, specialPrice: Number(e.target.value) })
                                }
                                className="w-full bg-transparent text-sm text-slate-900 font-mono tabular-nums focus:outline-none"
                              />
                            </div>
                          </div>
                          <div>
                            <label className="block text-xs font-medium text-slate-600 mb-1">
                              Regular Price (optional $)
                            </label>
                            <div className="flex items-center gap-2 rounded-2xl border border-slate-200/80 bg-[#f8fafc] px-3 py-2 focus-within:border-[#00a8b5] focus-within:bg-white focus-within:ring-2 focus-within:ring-[#00a8b5]/15 transition-all">
                              <DollarSign className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
                              <input
                                type="number"
                                step="0.5"
                                min="0"
                                value={draft.regularPrice ?? ''}
                                onChange={(e) =>
                                  setDraft({
                                    ...draft,
                                    regularPrice: e.target.value ? Number(e.target.value) : undefined,
                                  })
                                }
                                className="w-full bg-transparent text-sm text-slate-900 font-mono tabular-nums focus:outline-none"
                              />
                            </div>
                          </div>
                          <div>
                            <label className="block text-xs font-medium text-slate-600 mb-1">
                              Full-Screen Return Timer (sec)
                            </label>
                            <div className="flex items-center gap-2 rounded-2xl border border-slate-200/80 bg-[#f8fafc] px-3 py-2 focus-within:border-[#00a8b5] focus-within:bg-white focus-within:ring-2 focus-within:ring-[#00a8b5]/15 transition-all">
                              <Clock className="w-4 h-4 text-[#008b96] shrink-0" aria-hidden="true" />
                              <input
                                type="number"
                                step={1}
                                min={3}
                                max={300}
                                value={draft.returnTimerSec ?? 15}
                                onChange={(e) =>
                                  setDraft({
                                    ...draft,
                                    returnTimerSec: Number(e.target.value),
                                  })
                                }
                                className="w-full bg-transparent text-sm text-slate-900 font-mono tabular-nums focus:outline-none"
                              />
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                          <button
                            type="button"
                            onClick={() => setEditingId(null)}
                            className="min-h-[40px] inline-flex items-center gap-1.5 rounded-2xl border border-slate-200/90 bg-white px-4 py-2 text-xs font-semibold text-[#008b96] shadow-xs hover:bg-slate-50 whitespace-nowrap shrink-0 transition-colors"
                          >
                            <X className="w-3.5 h-3.5" aria-hidden="true" />
                            Cancel
                          </button>
                          <button
                            type="button"
                            onClick={saveEdit}
                            className="min-h-[40px] inline-flex items-center gap-1.5 rounded-2xl bg-[#00a8b5] hover:bg-[#0095a1] px-4 py-2 text-xs font-semibold text-white shadow-[0_4px_12px_rgba(0,168,181,0.28)] whitespace-nowrap shrink-0 transition-all"
                          >
                            <Check className="w-3.5 h-3.5" aria-hidden="true" />
                            Save Special
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex flex-col justify-between h-full gap-3">
                        <div>
                          <div className="flex items-start justify-between gap-3">
                            <h3 className="text-[15px] font-display font-semibold text-slate-900 leading-snug">
                              {special.title}
                            </h3>
                            <div className="text-right font-mono tabular-nums shrink-0">
                              <span className="text-sm font-semibold text-slate-900">
                                ${special.specialPrice.toFixed(2)}
                              </span>
                              {special.regularPrice && special.regularPrice > special.specialPrice && (
                                <span className="ml-1.5 text-xs text-slate-400 line-through">
                                  ${special.regularPrice.toFixed(2)}
                                </span>
                              )}
                            </div>
                          </div>
                          <p className="text-xs text-slate-600 mt-1 line-clamp-2 leading-relaxed">
                            {special.description}
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100 sm:border-t-0 sm:pt-0">
                          <div className="text-xs text-slate-500 flex flex-wrap items-center gap-x-1.5">
                            <span
                              className={
                                special.active ? 'text-emerald-700 font-semibold' : 'text-slate-400 font-medium'
                              }
                            >
                              {special.active ? 'Active' : 'Hidden'}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>{special.windowLabel}</span>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums">
                              {special.returnTimerSec ?? 15}s full-screen timer
                            </span>
                          </div>

                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => toggleActive(special.id)}
                              title={special.active ? 'Hide special' : 'Show special'}
                              aria-label={special.active ? 'Hide special' : 'Show special'}
                              className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-xl text-slate-500 hover:text-[#008b96] hover:bg-[#ecfeff] transition-colors"
                            >
                              {special.active ? (
                                <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                              ) : (
                                <EyeOff className="w-3.5 h-3.5" aria-hidden="true" />
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => startEdit(special)}
                              title="Edit special"
                              aria-label={`Edit ${special.title}`}
                              className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-xl text-slate-500 hover:text-[#008b96] hover:bg-[#ecfeff] transition-colors"
                            >
                              <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              onClick={() => removeSpecial(special.id)}
                              title="Delete special"
                              aria-label={`Delete ${special.title}`}
                              className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-xl text-slate-500 hover:text-red-700 hover:bg-red-50 transition-colors"
                            >
                              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
