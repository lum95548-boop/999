// 原生安卓 Capacitor 桥接层（状态栏防遮挡 / 返回键拦截 / 系统分享 / 触觉震动 / 每日定时通知）

export function isNativeApp() {
  return Boolean(
    window.Capacitor &&
      typeof window.Capacitor.isNativePlatform === 'function' &&
      window.Capacitor.isNativePlatform()
  );
}

/**
 * 同步原生状态栏外观，并关闭状态栏重叠（彻底避免国产挖孔屏/全面屏顶部遮挡）
 */
export async function syncNativeStatusBar(darkMode) {
  if (!isNativeApp()) return;
  try {
    const StatusBar = window.Capacitor?.Plugins?.StatusBar;
    if (!StatusBar) return;
    await StatusBar.setOverlaysWebView({ overlay: false });
    await StatusBar.setStyle({ style: darkMode ? 'DARK' : 'LIGHT' });
    await StatusBar.setBackgroundColor({ color: darkMode ? '#141311' : '#FAF9F6' });
  } catch {
    // 静默忽略
  }
}

/**
 * 注册安卓系统物理/手势返回键拦截器
 * handler 返回 true 表示已消费返回事件，返回 false 表示执行退出逻辑
 */
export function registerAndroidBackHandler(handler) {
  if (!isNativeApp()) return;
  try {
    const App = window.Capacitor?.Plugins?.App;
    if (!App) return;
    App.addListener('backButton', () => {
      const handled = handler();
      if (!handled) {
        App.exitApp();
      }
    });
  } catch {
    // 静默忽略
  }
}

/**
 * 触觉震动反馈（斩题、完成打卡、提醒）
 */
export async function triggerHaptic(type = 'light') {
  try {
    const Haptics = window.Capacitor?.Plugins?.Haptics;
    if (isNativeApp() && Haptics) {
      if (type === 'success') {
        await Haptics.notification({ type: 'SUCCESS' });
      } else if (type === 'warning') {
        await Haptics.notification({ type: 'WARNING' });
      } else {
        await Haptics.impact({ style: 'LIGHT' });
      }
      return;
    }
    if (navigator.vibrate) {
      navigator.vibrate(type === 'success' ? [18, 35, 22] : 14);
    }
  } catch {
    // 静默忽略
  }
}

/**
 * 安卓原生文件导出与系统分享（一键发微信 / QQ / 网盘 / 同步到 iPad）
 * 返回 true 表示已走原生分享，false 表示应回退到浏览器下载
 */
export async function nativeShareTextFile(filename, textContent, title = '奶蛙考研分享') {
  if (!isNativeApp()) return false;
  try {
    const Filesystem = window.Capacitor?.Plugins?.Filesystem;
    const Share = window.Capacitor?.Plugins?.Share;
    if (!Filesystem || !Share) return false;

    const writeRes = await Filesystem.writeFile({
      path: filename,
      data: textContent,
      directory: 'CACHE',
      encoding: 'utf8'
    });

    await Share.share({
      title,
      text: `${title}（${filename}）`,
      url: writeRes.uri,
      dialogTitle: '分享或保存文件'
    });
    return true;
  } catch (err) {
    // 用户主动取消分享不算报错
    if (String(err?.message || '').toLowerCase().includes('cancel')) return true;
    return false;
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

    await LocalNotifications.cancel({ notifications: [{ id: 202701 }] });
    if (!enabled) return { ok: true, status: 'cancelled' };

    const perm = await LocalNotifications.requestPermissions();
    if (perm.display !== 'granted') return { ok: false, reason: 'permission_denied' };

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
