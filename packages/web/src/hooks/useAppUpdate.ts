import { useCallback, useEffect, useState } from 'react';
import {
  checkForAppUpdate,
  dismissUpdateVersion,
  isUpdateDismissed,
  type UpdateCheckResult,
} from '../lib/appUpdate';
import { IS_STORE_BUILD, isSelfUpdateEnabled } from '../lib/distribution';

export function useAppUpdate() {
  const updateEnabled = !IS_STORE_BUILD && isSelfUpdateEnabled();
  const [updateCheck, setUpdateCheck] = useState<UpdateCheckResult | null>(null);
  const [updateBannerDismissed, setUpdateBannerDismissed] = useState(false);

  // Quietly auto-check GitHub Releases on launch & foreground resume (cached 12h).
  // Completely skipped (zero timers, listeners, or network requests) on store/demo builds.
  useEffect(() => {
    if (!updateEnabled) return;
    let active = true;

    const runCheck = () => {
      void checkForAppUpdate()
        .then((res) => {
          if (!active) return;
          setUpdateCheck(res);
          setUpdateBannerDismissed(isUpdateDismissed(res.latest.version));
        })
        .catch(() => {
          // Offline or rate-limited: fail silently for background auto-checks
        });
    };

    const timer = window.setTimeout(runCheck, 1500);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        runCheck();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      active = false;
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [updateEnabled]);

  const handleUpdateChecked = useCallback(
    (next: UpdateCheckResult) => {
      if (!updateEnabled) return;
      setUpdateCheck(next);
      if (next.hasUpdate) {
        setUpdateBannerDismissed(false);
      }
    },
    [updateEnabled],
  );

  const handleDismissUpdateBanner = useCallback(() => {
    if (!updateEnabled) return;
    if (updateCheck) {
      dismissUpdateVersion(updateCheck.latest.version);
    }
    setUpdateBannerDismissed(true);
  }, [updateCheck, updateEnabled]);

  return {
    updateEnabled,
    updateCheck: updateEnabled ? updateCheck : null,
    updateBannerDismissed,
    handleUpdateChecked,
    handleDismissUpdateBanner,
  };
}
