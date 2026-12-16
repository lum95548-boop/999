// 原生安卓 Capacitor 桥接层（在 APK 中启用原生定时提醒与状态栏控制；浏览器预览时自动静默降级）

export function isNativeApp() {
  return Boolean(window.Capacitor && typeof window.Capacitor.isNativePlatform === 'function' && window.Capacitor.isNativePlatform());
}

/**
 * 同步原生状态栏外观（深色/浅色模式）
 */
export async function syncNativeStatusBar(darkMode) {
  if (!isNativeApp()) return;
  try {
    const StatusBar = window.Capacitor?.Plugins?.StatusBar;
    if (!StatusBar) return;
    await StatusBar.setStyle({ style: darkMode ? 'DARK' : 'LIGHT' });
    await StatusBar.setBackgroundColor({ color: darkMode ? '#141311' : '#FAF9F6' });
  } catch {
    // 静默忽略
  }
}

/**
 * 注册或取消安卓系统级每日定时复习提醒通知
 */
export async function syncDailyReminder({ enabled, timeStr = '20:30', daysLeft = 0, dueCount = 0 }) {
  if (!isNativeApp()) {
    return { ok: false, reason: 'web_preview' };
  }
  try {
    const LocalNotifications = window.Capacitor?.Plugins?.LocalNotifications;
    if (!LocalNotifications) return { ok: false, reason: 'plugin_missing' };

    // 先取消旧的每日提醒（ID 固定为 202701）
    await LocalNotifications.cancel({ notifications: [{ id: 202701 }] });

    if (!enabled) {
      return { ok: true, status: 'cancelled' };
    }

    const perm = await LocalNotifications.requestPermissions();
    if (perm.display !== 'granted') {
      return { ok: false, reason: 'permission_denied' };
    }

    const [hourStr, minStr] = (timeStr || '20:30').split(':');
    const hour = Math.min(23, Math.max(0, Number(hourStr) || 20));
    const minute = Math.min(59, Math.max(0, Number(minStr) || 30));

    const bodyText =
      dueCount > 0
        ? `距离考研还有 ${daysLeft} 天，今日有 ${dueCount} 道错题等你重刷，奶蛙陪你稳稳上岸！`
        : `距离考研还有 ${daysLeft} 天，记得打开奶蛙考研复盘今日错题！`;

    await LocalNotifications.schedule({
      notifications: [
        {
          id: 202701,
          title: '奶蛙考研 · 每日重刷提醒',
          body: bodyText,
          schedule: {
            on: { hour, minute },
            repeats: true,
            allowWhileIdle: true
          }
        }
      ]
    });
    return { ok: true, status: 'scheduled', timeStr };
  } catch (err) {
    return { ok: false, reason: err?.message || 'unknown_error' };
  }
}
