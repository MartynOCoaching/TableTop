import React, { useState } from 'react';
import {
  AlignLeft,
  ArrowDown,
  ArrowUp,
  CalendarClock,
  Check,
  Clock,
  Eye,
  EyeOff,
  Info,
  MonitorPlay,
  MousePointerClick,
  Pencil,
  Tag,
  Trash2,
  Type,
  X,
} from 'lucide-react';
import { PromotionItem, PromotionSchedule } from '../types';
import { evaluatePromotionSchedule } from '../utils/schedule';
import { MediaAsset } from './MediaAsset';
import { MediaDropzone, UploadedMediaResult } from './MediaDropzone';
import { saveMediaFile } from '../utils/storage';

interface PromotionsManagerProps {
  promotions: PromotionItem[];
  onChange: (next: PromotionItem[]) => void;
  onPreviewSlide: (promoId: string, openEmulator?: boolean) => void;
}

const DEFAULT_SCHEDULE: PromotionSchedule = {
  mode: 'always',
  startDate: '',
  endDate: '',
  startTime: '',
  endTime: '',
};

export const PromotionsManager: React.FC<PromotionsManagerProps> = ({
  promotions,
  onChange,
  onPreviewSlide,
}) => {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<Partial<PromotionItem>>({});
  const [dragTargetId, setDragTargetId] = useState<string | null>(null);
  const [showPromotionsInfo, setShowPromotionsInfo] = useState(false);

  const handleBulkUpload = (results: UploadedMediaResult[]) => {
    const newSlides: PromotionItem[] = results.map((res, index) => {
      return {
        id: `promo-${Date.now()}-${index}`,
        title: '',
        subtitle: '',
        scheduleLabel: '',
        durationSec: res.mediaKind === 'video' ? 12 : 8,
        mediaUrl: res.mediaUrl,
        mediaKind: res.mediaKind,
        mediaAssetId: res.mediaAssetId,
        active: true,
        ctaLabel: '',
        schedule: { ...DEFAULT_SCHEDULE },
      };
    });

    const updated = [...newSlides, ...promotions];
    onChange(updated);

    if (newSlides.length === 1) {
      setEditingId(newSlides[0].id);
      setDraft(newSlides[0]);
      onPreviewSlide(newSlides[0].id, false);
    }
  };

  const handleReplaceMediaDrop = async (e: React.DragEvent, promoId: string) => {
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
      promotions.map((item) =>
        item.id === promoId
          ? {
              ...item,
              mediaUrl: saved.objectUrl,
              mediaKind: isVideo ? 'video' : 'image',
              mediaAssetId: saved.assetId,
            }
          : item
      )
    );
    onPreviewSlide(promoId, false);
  };

  const startEdit = (item: PromotionItem) => {
    setEditingId(item.id);
    setDraft({
      ...item,
      schedule: item.schedule ? { ...item.schedule } : { ...DEFAULT_SCHEDULE },
    });
  };

  const updateDraftSchedule = (patch: Partial<PromotionSchedule>) => {
    setDraft((prev) => ({
      ...prev,
      schedule: {
        ...(prev.schedule ?? DEFAULT_SCHEDULE),
        ...patch,
      },
    }));
  };

  const saveEdit = () => {
    if (!editingId) return;
    const rawSched = draft.schedule;
    const hasAnyBounds =
      rawSched?.mode === 'scheduled' &&
      Boolean(
        rawSched.startDate || rawSched.endDate || rawSched.startTime || rawSched.endTime
      );

    const normalizedSchedule: PromotionSchedule = hasAnyBounds
      ? {
          mode: 'scheduled',
          startDate: rawSched?.startDate || undefined,
          endDate: rawSched?.endDate || undefined,
          startTime: rawSched?.startTime || undefined,
          endTime: rawSched?.endTime || undefined,
        }
      : { mode: 'always' };

    onChange(
      promotions.map((item) =>
        item.id === editingId
          ? {
              ...item,
              title: draft.title?.trim() ?? '',
              subtitle: draft.subtitle?.trim() ?? '',
              scheduleLabel: draft.scheduleLabel?.trim() ?? '',
              durationSec: Math.max(3, Math.min(60, Number(draft.durationSec) || 8)),
              ctaLabel: draft.ctaLabel?.trim() ?? '',
              schedule: normalizedSchedule,
            }
          : item
      )
    );
    setEditingId(null);
    setDraft({});
  };

  const moveItem = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= promotions.length) return;
    const copy = [...promotions];
    const [removed] = copy.splice(index, 1);
    copy.splice(target, 0, removed);
    onChange(copy);
  };

  const toggleActive = (id: string) => {
    onChange(
      promotions.map((item) => (item.id === id ? { ...item, active: !item.active } : item))
    );
  };

  const removeItem = (id: string) => {
    onChange(promotions.filter((item) => item.id !== id));
    if (editingId === id) {
      setEditingId(null);
    }
  };

  const now = new Date();
  const liveNowCount = promotions.filter(
    (p) => evaluatePromotionSchedule(p, now).isEligible
  ).length;
  const scheduledUpcomingCount = promotions.filter(
    (p) => p.active && !evaluatePromotionSchedule(p, now).isEligible
  ).length;

  return (
    <div className="space-y-5">
      {/* Header Card */}
      <div className="rounded-[24px] border border-white/90 bg-white px-5 py-4.5 shadow-[0_6px_24px_rgba(15,23,42,0.05)] flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 relative">
          <h2 className="text-lg sm:text-xl font-display font-semibold tracking-tight text-slate-900">
            Promotions Carousel
          </h2>

          <button
            type="button"
            onClick={() => setShowPromotionsInfo(!showPromotionsInfo)}
            className="min-w-[32px] min-h-[32px] flex items-center justify-center rounded-xl text-slate-400 hover:text-[#008b96] hover:bg-[#ecfeff] transition-colors"
            aria-label="More information about Promotions & Attract Loop"
            aria-expanded={showPromotionsInfo}
          >
            <Info size={17} />
          </button>

          {showPromotionsInfo && (
            <div className="absolute top-full left-0 mt-2.5 z-50 w-80 max-w-[calc(100vw-3rem)] bg-white border border-slate-200/80 rounded-2xl shadow-[0_14px_38px_rgba(15,23,42,0.12)] p-4">
              <div className="flex items-center justify-between mb-2">
                <h3 className="text-sm font-display font-semibold text-slate-900">
                  Promotions &amp; Attract Loop
                </h3>

                <button
                  type="button"
                  onClick={() => setShowPromotionsInfo(false)}
                  className="min-w-[28px] min-h-[28px] flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors"
                  aria-label="Close information"
                >
                  <X size={16} />
                </button>
              </div>

              <p className="text-xs text-slate-600 leading-relaxed">
                Upload venue photos or looping videos and schedule specific
                date ranges or hours for playback.
              </p>
            </div>
          )}
        </div>

        <div className="text-xs text-slate-500 tabular-nums flex flex-wrap items-center gap-x-1.5">
          <span className="font-semibold text-emerald-700">{liveNowCount} playing now</span>

          {scheduledUpcomingCount > 0 && (
            <>
              <span aria-hidden="true">·</span>
              <span className="font-medium text-amber-700">{scheduledUpcomingCount} scheduled</span>
            </>
          )}

          <span aria-hidden="true">·</span>
          <span>{promotions.length} total slides</span>
        </div>
      </div>

      <MediaDropzone
        onUpload={handleBulkUpload}
        acceptVideo
        multiple
        title="Browse Files"
        subtitle="Supports JPG, PNG, WebP, MP4, WebM"
      />

      {promotions.length === 0 ? (
        <div className="rounded-[24px] border border-white/90 bg-white px-6 py-12 text-center shadow-[0_6px_24px_rgba(15,23,42,0.05)]">
          <div className="w-12 h-12 rounded-2xl bg-[#ecfeff] border border-[#00a8b5]/20 flex items-center justify-center mx-auto mb-3">
            <MonitorPlay className="w-6 h-6 text-[#008b96]" aria-hidden="true" />
          </div>
          <p className="text-base font-display font-semibold text-slate-900">
            No promotion slides yet
          </p>
          <p className="text-xs text-slate-500 mt-1.5 max-w-sm mx-auto leading-relaxed">
            Drop an image or short promotional video above to build your tabletop attract loop.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {promotions.map((promo, idx) => {
            const isEditing = editingId === promo.id;
            const isDragTarget = dragTargetId === promo.id;
            const evalResult = evaluatePromotionSchedule(promo, now);

            const statusColorClass =
              evalResult.status === 'live'
                ? 'text-emerald-700'
                : evalResult.status === 'scheduled' || evalResult.status === 'off-hours'
                  ? 'text-amber-700'
                  : 'text-slate-400';

            const draftSchedule = draft.schedule ?? DEFAULT_SCHEDULE;
            const draftEval = isEditing
              ? evaluatePromotionSchedule(
                  {
                    ...promo,
                    active: draft.active ?? promo.active,
                    schedule: draftSchedule,
                  },
                  now
                )
              : null;

            return (
              <div
                key={promo.id}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragTargetId(promo.id);
                }}
                onDragLeave={() => setDragTargetId(null)}
                onDrop={(e) => void handleReplaceMediaDrop(e, promo.id)}
                className={`rounded-2xl border p-4 transition-all ${
                  isDragTarget
                    ? 'border-[#00a8b5] bg-[#ecfeff]/60 ring-2 ring-[#00a8b5]/20'
                    : promo.active
                      ? 'border-slate-200/80 bg-white shadow-[0_2px_12px_rgba(15,23,42,0.04)] hover:border-slate-300/90'
                      : 'border-slate-200/70 bg-slate-50/90'
                }`}
              >
                <div className="flex flex-col sm:flex-row gap-4">
                  <div className="relative w-full sm:w-44 aspect-video rounded-2xl overflow-hidden bg-slate-950 shrink-0 border border-slate-200/80 flex items-center justify-center">
                    <MediaAsset
                      src={promo.mediaUrl}
                      assetId={promo.mediaAssetId}
                      kind={promo.mediaKind}
                      alt={promo.title}
                      fit="contain"
                    />
                    {!evalResult.isEligible && (
                      <div className="absolute inset-0 bg-slate-950/60 flex items-center justify-center px-2 text-center">
                        <span className="text-xs font-semibold text-white">
                          {evalResult.status === 'paused'
                            ? 'Paused'
                            : evalResult.status === 'scheduled'
                              ? 'Scheduled'
                              : evalResult.status === 'off-hours'
                                ? 'Off-Hours'
                                : 'Ended'}
                        </span>
                      </div>
                    )}
                  </div>

                  <div className="flex-1 min-w-0">
                    {isEditing ? (
                      <div className="space-y-3.5">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div>
                            <label className="block text-xs font-medium text-slate-600 mb-1">
                              Slide Headline
                            </label>
                            <div className="flex items-center gap-2.5 rounded-2xl border border-slate-200/80 bg-[#f8fafc] px-3 py-2 focus-within:border-[#00a8b5] focus-within:bg-white focus-within:ring-2 focus-within:ring-[#00a8b5]/15 transition-all">
                              <Type className="w-4 h-4 text-[#008b96] shrink-0" aria-hidden="true" />
                              <input
                                type="text"
                                value={draft.title ?? ''}
                                onChange={(e) => setDraft({ ...draft, title: e.target.value })}
                                placeholder="Optional — leave blank for no screen text"
                                className="w-full bg-transparent text-sm font-medium text-slate-900 placeholder:text-slate-400 focus:outline-none"
                              />
                            </div>
                          </div>
                          <div>
                            <label className="block text-xs font-medium text-slate-600 mb-1">
                              Display Caption
                            </label>
                            <div className="flex items-center gap-2.5 rounded-2xl border border-slate-200/80 bg-[#f8fafc] px-3 py-2 focus-within:border-[#00a8b5] focus-within:bg-white focus-within:ring-2 focus-within:ring-[#00a8b5]/15 transition-all">
                              <Tag className="w-4 h-4 text-[#008b96] shrink-0" aria-hidden="true" />
                              <input
                                type="text"
                                value={draft.scheduleLabel ?? ''}
                                onChange={(e) => setDraft({ ...draft, scheduleLabel: e.target.value })}
                                placeholder="Optional — e.g. Happy Hour · 4–7 PM"
                                className="w-full bg-transparent text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none"
                              />
                            </div>
                          </div>
                        </div>

                        <div>
                          <label className="block text-xs font-medium text-slate-600 mb-1">
                            Offer Description
                          </label>
                          <div className="flex items-center gap-2.5 rounded-2xl border border-slate-200/80 bg-[#f8fafc] px-3 py-2 focus-within:border-[#00a8b5] focus-within:bg-white focus-within:ring-2 focus-within:ring-[#00a8b5]/15 transition-all">
                            <AlignLeft className="w-4 h-4 text-[#008b96] shrink-0" aria-hidden="true" />
                            <input
                              type="text"
                              value={draft.subtitle ?? ''}
                              onChange={(e) => setDraft({ ...draft, subtitle: e.target.value })}
                              placeholder="Optional — leave blank for image only"
                              className="w-full bg-transparent text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none"
                            />
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div>
                            <label className="block text-xs font-medium text-slate-600 mb-1">
                              Button Label
                            </label>
                            <div className="flex items-center gap-2.5 rounded-2xl border border-slate-200/80 bg-[#f8fafc] px-3 py-2 focus-within:border-[#00a8b5] focus-within:bg-white focus-within:ring-2 focus-within:ring-[#00a8b5]/15 transition-all">
                              <MousePointerClick className="w-4 h-4 text-[#008b96] shrink-0" aria-hidden="true" />
                              <input
                                type="text"
                                value={draft.ctaLabel ?? ''}
                                onChange={(e) => setDraft({ ...draft, ctaLabel: e.target.value })}
                                placeholder="Optional — leave blank to hide button"
                                className="w-full bg-transparent text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none"
                              />
                            </div>
                          </div>
                          <div>
                            <label className="block text-xs font-medium text-slate-600 mb-1">
                              Duration (sec)
                            </label>
                            <div className="flex items-center gap-2.5 rounded-2xl border border-slate-200/80 bg-[#f8fafc] px-3 py-2 focus-within:border-[#00a8b5] focus-within:bg-white focus-within:ring-2 focus-within:ring-[#00a8b5]/15 transition-all">
                              <Clock className="w-4 h-4 text-[#008b96] shrink-0" aria-hidden="true" />
                              <input
                                type="number"
                                min={3}
                                max={60}
                                value={draft.durationSec ?? 8}
                                onChange={(e) =>
                                  setDraft({ ...draft, durationSec: Number(e.target.value) })
                                }
                                className="w-full bg-transparent text-sm text-slate-900 font-mono tabular-nums focus:outline-none"
                              />
                            </div>
                          </div>
                        </div>

                        {/* Playback Schedule Section */}
                        <div className="pt-3 border-t border-slate-100 space-y-3">
                          <div className="flex flex-wrap items-center justify-between gap-2.5">
                            <span className="text-xs font-display font-semibold text-slate-900">
                              Playback Schedule
                            </span>
                            <div className="flex items-center gap-1 p-1 rounded-2xl bg-slate-100/90 border border-slate-200/60">
                              <button
                                type="button"
                                onClick={() => updateDraftSchedule({ mode: 'always' })}
                                className={`px-3 py-1.5 text-xs font-semibold rounded-xl transition-all whitespace-nowrap ${
                                  draftSchedule.mode !== 'scheduled'
                                    ? 'bg-white text-[#008b96] shadow-xs'
                                    : 'text-slate-600 hover:text-slate-900'
                                }`}
                              >
                                Always Active
                              </button>
                              <button
                                type="button"
                                onClick={() => updateDraftSchedule({ mode: 'scheduled' })}
                                className={`px-3 py-1.5 text-xs font-semibold rounded-xl transition-all whitespace-nowrap ${
                                  draftSchedule.mode === 'scheduled'
                                    ? 'bg-white text-[#008b96] shadow-xs'
                                    : 'text-slate-600 hover:text-slate-900'
                                }`}
                              >
                                Date / Time Window
                              </button>
                            </div>
                          </div>

                          {draftSchedule.mode === 'scheduled' && (
                            <div className="space-y-3 rounded-2xl bg-[#f8fafc] border border-slate-200/80 p-3.5">
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <div>
                                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                                    Start Date (optional)
                                  </label>
                                  <input
                                    type="date"
                                    value={draftSchedule.startDate ?? ''}
                                    onChange={(e) =>
                                      updateDraftSchedule({ startDate: e.target.value })
                                    }
                                    className="w-full rounded-2xl border border-slate-200/80 bg-white px-3 py-2 text-xs font-mono tabular-nums text-slate-900 shadow-[0_1px_4px_rgba(15,23,42,0.03)] focus:border-[#00a8b5] focus:ring-2 focus:ring-[#00a8b5]/15 focus:outline-none transition-all"
                                  />
                                </div>
                                <div>
                                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                                    End Date (optional)
                                  </label>
                                  <input
                                    type="date"
                                    value={draftSchedule.endDate ?? ''}
                                    min={draftSchedule.startDate || undefined}
                                    onChange={(e) =>
                                      updateDraftSchedule({ endDate: e.target.value })
                                    }
                                    className="w-full rounded-2xl border border-slate-200/80 bg-white px-3 py-2 text-xs font-mono tabular-nums text-slate-900 shadow-[0_1px_4px_rgba(15,23,42,0.03)] focus:border-[#00a8b5] focus:ring-2 focus:ring-[#00a8b5]/15 focus:outline-none transition-all"
                                  />
                                </div>
                              </div>

                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <div>
                                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                                    Daily Start Time (optional)
                                  </label>
                                  <input
                                    type="time"
                                    value={draftSchedule.startTime ?? ''}
                                    onChange={(e) =>
                                      updateDraftSchedule({ startTime: e.target.value })
                                    }
                                    className="w-full rounded-2xl border border-slate-200/80 bg-white px-3 py-2 text-xs font-mono tabular-nums text-slate-900 shadow-[0_1px_4px_rgba(15,23,42,0.03)] focus:border-[#00a8b5] focus:ring-2 focus:ring-[#00a8b5]/15 focus:outline-none transition-all"
                                  />
                                </div>
                                <div>
                                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                                    Daily End Time (optional)
                                  </label>
                                  <input
                                    type="time"
                                    value={draftSchedule.endTime ?? ''}
                                    onChange={(e) =>
                                      updateDraftSchedule({ endTime: e.target.value })
                                    }
                                    className="w-full rounded-2xl border border-slate-200/80 bg-white px-3 py-2 text-xs font-mono tabular-nums text-slate-900 shadow-[0_1px_4px_rgba(15,23,42,0.03)] focus:border-[#00a8b5] focus:ring-2 focus:ring-[#00a8b5]/15 focus:outline-none transition-all"
                                  />
                                </div>
                              </div>

                              {draftEval && (
                                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600 pt-0.5">
                                  <span>
                                    Status:{' '}
                                    <span className="font-semibold text-slate-900">
                                      {draftEval.statusLabel}
                                    </span>
                                    <span className="mx-1.5" aria-hidden="true">·</span>
                                    <span>{draftEval.windowSummary}</span>
                                  </span>
                                  {(draftSchedule.startDate ||
                                    draftSchedule.endDate ||
                                    draftSchedule.startTime ||
                                    draftSchedule.endTime) && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        updateDraftSchedule({
                                          startDate: '',
                                          endDate: '',
                                          startTime: '',
                                          endTime: '',
                                        })
                                      }
                                      className="font-medium text-[#008b96] hover:underline whitespace-nowrap"
                                    >
                                      Clear dates/times
                                    </button>
                                  )}
                                </div>
                              )}
                            </div>
                          )}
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
                            Save Slide
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex flex-col justify-between h-full gap-3">
                        <div>
                          <div className="flex items-start justify-between gap-3">
                            <h3 className="text-[15px] font-display font-semibold text-slate-900 leading-snug">
                              {promo.title || (
                                <span className="font-normal text-slate-400">
                                  No overlay text
                                </span>
                              )}
                            </h3>
                            <span className={`text-xs font-semibold shrink-0 ${statusColorClass}`}>
                              {evalResult.statusLabel}
                            </span>
                          </div>
                          {promo.subtitle && (
                            <p className="text-xs text-slate-600 mt-1 line-clamp-2 leading-relaxed">
                              {promo.subtitle}
                            </p>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100 sm:border-t-0 sm:pt-0">
                          <div className="text-xs text-slate-500 tabular-nums flex flex-wrap items-center gap-x-1.5">
                            <span>{promo.mediaKind === 'video' ? 'Video' : 'Image'}</span>
                            <span aria-hidden="true">·</span>
                            <span>{promo.durationSec}s hold</span>
                            {(promo.schedule?.mode === 'scheduled' || promo.scheduleLabel) && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span>
                                  {promo.schedule?.mode === 'scheduled'
                                    ? evalResult.windowSummary
                                    : promo.scheduleLabel}
                                </span>
                              </>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-1">
                            <button
                              type="button"
                              onClick={() => onPreviewSlide(promo.id)}
                              title="Preview slide in emulator"
                              className="min-h-[38px] inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs font-semibold text-[#008b96] hover:bg-[#ecfeff] transition-colors whitespace-nowrap shrink-0"
                            >
                              <MonitorPlay className="w-3.5 h-3.5" aria-hidden="true" />
                              Preview
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingId(promo.id);
                                setDraft({
                                  ...promo,
                                  schedule:
                                    promo.schedule?.mode === 'scheduled'
                                      ? { ...promo.schedule }
                                      : { ...DEFAULT_SCHEDULE, mode: 'scheduled' },
                                });
                              }}
                              title="Schedule date or time window"
                              className="min-h-[38px] inline-flex items-center gap-1.5 rounded-xl border border-slate-200/80 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
                            >
                              <CalendarClock className="w-3.5 h-3.5 text-[#008b96]" aria-hidden="true" />
                              Schedule
                            </button>
                            <button
                              type="button"
                              onClick={() => moveItem(idx, -1)}
                              disabled={idx === 0}
                              title="Move slide up"
                              aria-label="Move slide up"
                              className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-xl text-slate-500 hover:text-[#008b96] hover:bg-[#ecfeff] disabled:opacity-30 transition-colors"
                            >
                              <ArrowUp className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              onClick={() => moveItem(idx, 1)}
                              disabled={idx === promotions.length - 1}
                              title="Move slide down"
                              aria-label="Move slide down"
                              className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-xl text-slate-500 hover:text-[#008b96] hover:bg-[#ecfeff] disabled:opacity-30 transition-colors"
                            >
                              <ArrowDown className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              onClick={() => toggleActive(promo.id)}
                              title={promo.active ? 'Pause slide' : 'Activate slide'}
                              aria-label={promo.active ? 'Pause slide' : 'Activate slide'}
                              className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-xl text-slate-500 hover:text-[#008b96] hover:bg-[#ecfeff] transition-colors"
                            >
                              {promo.active ? (
                                <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                              ) : (
                                <EyeOff className="w-3.5 h-3.5" aria-hidden="true" />
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => startEdit(promo)}
                              title="Edit slide details"
                              aria-label="Edit slide details"
                              className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-xl text-slate-500 hover:text-[#008b96] hover:bg-[#ecfeff] transition-colors"
                            >
                              <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              onClick={() => removeItem(promo.id)}
                              title="Remove slide"
                              aria-label="Remove slide"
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
