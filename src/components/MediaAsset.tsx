import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Film, Image as ImageIcon } from 'lucide-react';
import {
  extractCloudMediaKey,
  getCachedCloudMediaUrlSync,
  isValidCloudMediaKey,
  resolveCloudMediaObjectUrl,
} from '../services/cloudMediaService';
import { MediaKind } from '../types';
import { loadMediaObjectUrl } from '../utils/storage';

export type MediaFitMode = 'cover' | 'contain' | 'smart';

export function isNineSixteenRatio(width: number, height: number): boolean {
  if (!width || !height) return false;
  const ratio = width / height;
  // 9:16 is 0.5625; match portrait 9:16 assets with slight tolerance (0.50–0.62)
  return ratio >= 0.5 && ratio <= 0.62;
}

interface MediaAssetProps {
  src?: string;
  assetId?: string;
  kind?: MediaKind;
  alt: string;
  className?: string;
  fit?: MediaFitMode;
  onAspectChange?: (isNineSixteen: boolean) => void;
  onError?: () => void;
  autoPlay?: boolean;
  muted?: boolean;
  loop?: boolean;
  controls?: boolean;
}

export const MediaAsset: React.FC<MediaAssetProps> = ({
  src,
  assetId,
  kind = 'image',
  alt,
  className,
  fit = 'cover',
  onAspectChange,
  onError,
  autoPlay = true,
  muted = true,
  loop = true,
  controls = false,
}) => {
  const [hasError, setHasError] = useState(false);
  const [resolving, setResolving] = useState(false);
  const [fallbackTried, setFallbackTried] = useState(false);
  const [resolvedSrc, setResolvedSrc] = useState<string | null>(() =>
    getCachedCloudMediaUrlSync(src, assetId)
  );
  const [detectedNineSixteen, setDetectedNineSixteen] = useState<boolean | null>(null);
  const resolveSeqRef = useRef(0);
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;

  const attemptCloudResolve = useCallback(async (): Promise<string | null> => {
    const cloudKey = extractCloudMediaKey(src, assetId);
    if (cloudKey) {
      const fromCloud = await resolveCloudMediaObjectUrl(cloudKey);
      if (fromCloud) return fromCloud;
    }
    if (assetId) {
      const fromLocalOrCloud = await loadMediaObjectUrl(assetId);
      if (fromLocalOrCloud) return fromLocalOrCloud;
    }
    if (isValidCloudMediaKey(cloudKey)) {
      return resolveCloudMediaObjectUrl(cloudKey);
    }
    return null;
  }, [src, assetId]);

  useEffect(() => {
    let active = true;
    const seq = ++resolveSeqRef.current;
    const syncCached = getCachedCloudMediaUrlSync(src, assetId);
    setHasError(false);
    setFallbackTried(false);
    setDetectedNineSixteen(null);

    if (syncCached) {
      setResolvedSrc(syncCached);
      setResolving(false);
      return () => {
        active = false;
      };
    }

    setResolvedSrc(null);

    const trimmed = (src ?? '').trim();
    const cloudKey = extractCloudMediaKey(trimmed, assetId);
    const shouldPreResolveFromCloud =
      trimmed.startsWith('firestore-media://') ||
      (trimmed.startsWith('blob:') && Boolean(cloudKey || assetId)) ||
      (!trimmed && Boolean(cloudKey || assetId));

    if (shouldPreResolveFromCloud) {
      setResolving(true);
      setFallbackTried(true);
      void attemptCloudResolve().then((url) => {
        if (!active || resolveSeqRef.current !== seq) return;
        setResolving(false);
        if (url) {
          setResolvedSrc(url);
        } else {
          setHasError(true);
          onErrorRef.current?.();
        }
      });
    } else {
      setResolving(false);
    }

    return () => {
      active = false;
    };
  }, [src, assetId, kind, attemptCloudResolve]);

  const handleMediaError = useCallback(() => {
    if (fallbackTried) {
      setHasError(true);
      onErrorRef.current?.();
      return;
    }
    setFallbackTried(true);
    const cloudKey = extractCloudMediaKey(src, assetId);
    if (!cloudKey && !assetId) {
      setHasError(true);
      onErrorRef.current?.();
      return;
    }

    const seq = resolveSeqRef.current;
    setResolving(true);
    void attemptCloudResolve().then((url) => {
      if (resolveSeqRef.current !== seq) return;
      setResolving(false);
      if (url) {
        setResolvedSrc(url);
        setHasError(false);
      } else {
        setHasError(true);
        onErrorRef.current?.();
      }
    });
  }, [fallbackTried, src, assetId, attemptCloudResolve]);

  const resolvedClassName = (() => {
    if (className) return className;
    if (fit === 'contain') {
      return 'max-w-full max-h-full w-full h-full object-contain';
    }
    if (fit === 'smart') {
      return detectedNineSixteen
        ? 'w-full h-full object-cover'
        : 'max-w-full max-h-full w-full h-full object-contain';
    }
    return 'w-full h-full object-cover';
  })();

  const reportDimensions = (width: number, height: number) => {
    const match = isNineSixteenRatio(width, height);
    setDetectedNineSixteen(match);
    onAspectChange?.(match);
  };

  const activeSrc = resolvedSrc || (src && !src.startsWith('firestore-media://') ? src : '');

  if (resolving) {
    return (
      <div
        className={`flex items-center justify-center bg-stone-900/90 animate-pulse w-full h-full ${className ?? ''}`}
        role="img"
        aria-label={alt}
      />
    );
  }

  if (!activeSrc || hasError) {
    return (
      <div
        className={`flex flex-col items-center justify-center bg-gradient-to-br from-slate-800 via-slate-900 to-stone-900 text-slate-300 p-4 text-center w-full h-full ${className ?? ''}`}
        role="img"
        aria-label={alt}
      >
        {kind === 'video' ? (
          <Film className="w-6 h-6 mb-2 text-amber-400/80" aria-hidden="true" />
        ) : (
          <ImageIcon className="w-6 h-6 mb-2 text-amber-400/80" aria-hidden="true" />
        )}
        <span className="text-xs font-medium text-slate-200 line-clamp-2 max-w-[180px]">{alt}</span>
      </div>
    );
  }

  if (kind === 'video') {
    return (
      <video
        src={activeSrc}
        className={resolvedClassName}
        autoPlay={autoPlay}
        muted={muted}
        loop={loop}
        controls={controls}
        preload="metadata"
        playsInline
        onLoadedMetadata={(e) =>
          reportDimensions(e.currentTarget.videoWidth, e.currentTarget.videoHeight)
        }
        onError={handleMediaError}
        aria-label={alt}
      />
    );
  }

  return (
    <img
      src={activeSrc}
      alt={alt}
      referrerPolicy="no-referrer"
      className={resolvedClassName}
      onLoad={(e) =>
        reportDimensions(e.currentTarget.naturalWidth, e.currentTarget.naturalHeight)
      }
      onError={handleMediaError}
    />
  );
};
