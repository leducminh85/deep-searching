'use client';

import React, { useRef, useState, useEffect, useLayoutEffect } from 'react';
import Link from 'next/link';
import { Sun, Moon, Highlighter, LogOut, Languages, Captions, CircleHelp, Layers, X, Play, Maximize2, SlidersHorizontal } from 'lucide-react';
import NotificationBell from '../components/NotificationBell';
import { getDemoNotifications } from '../lib/tourDemoData';
import dynamic from 'next/dynamic';
import DataTable from '../components/DataTable';
import ProfileManager from '../components/ProfileManager';

const Joyride = dynamic(() => import('react-joyride'), { ssr: false });
const VALID_SEARCH_MODES = new Set(['and', 'or']);
const SEARCH_MODE_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;
const ADVANCED_TUTORIAL_VIDEO_SRC = '/toturial.mp4';
// Bump when a new batch of features gets its own "what's new" tour.
const WHATS_NEW_STORAGE_KEY = 'hasSeenWhatsNew:2026-12-duplicates';

// Steps with a `demo` key open that UI with sample data (see lib/tourDemoData.js) while shown.
// `unionOf` spotlights several elements at once (e.g. the search bar and its history list):
// an invisible box (.tour-union-target) is laid over all of them and used as the target.
// They must be seen through: no skip, close button, overlay click or Escape.
const NO_SKIP = { showSkipButton: false, hideCloseButton: true, disableOverlayClose: true, disableCloseOnEsc: true };
const EARLIER_FEATURE_STEPS = [
  {
    target: '.tour-union-target',
    unionOf: ['.search-wrapper', '.ai-topic-input-wrap', '.search-history-dropdown'],
    placement: 'bottom',
    demo: 'history',
    ...NO_SKIP,
    title: 'Mới: Lịch sử tìm kiếm',
    content: '5 lần tìm gần nhất. Chọn để tìm lại.',
  },
  {
    target: '.filter-preset-group',
    placement: 'left',
    demo: 'presets',
    ...NO_SKIP,
    title: 'Mới: Bộ lọc đã lưu',
    content: 'Lưu bộ lọc hay dùng, chọn lại 1 chạm.',
  },
  {
    target: '.tour-union-target',
    unionOf: ['.notif-wrap', '.notif-panel'],
    placement: 'left',
    demo: 'notifications',
    ...NO_SKIP,
    title: 'Mới: Thông báo',
    content: 'Kênh mới, yêu cầu được duyệt, tin từ admin.',
  },
];

// The latest batch: shown once to users who already saw the tour.
const WHATS_NEW_STEPS = [
  {
    target: '.tour-group',
    placement: 'bottom',
    demo: 'group',
    ...NO_SKIP,
    title: 'Mới: Gộp video trùng tình huống',
    content: 'Bật để mỗi tình huống chỉ hiện 1 video.',
  },
  {
    target: '.tour-dup-demo .duplicate-toggle',
    placement: 'bottom',
    demo: 'duplicateToggle',
    ...NO_SKIP,
    title: 'Mới: Nút "N video trùng"',
    content: 'Bấm vào đây để mở các video cùng tình huống.',
  },
  {
    target: '.tour-union-target',
    unionOf: ['.tour-dup-demo'],
    placement: 'bottom',
    demo: 'duplicates',
    ...NO_SKIP,
    title: 'Mới: Các video trùng',
    content: 'Hiện ngay bên dưới video đại diện.',
  },
];

// Lets the first demo panel mount before Joyride measures it. Open animations are
// disabled during demos (.tour-demo-active), so later steps switch in the same render.
const DEMO_SETTLE_MS = 60;

function getCookieValue(name) {
  if (typeof document === 'undefined') return null;
  try {
    const match = document.cookie.match(new RegExp(`(?:^|; )${name}=([^;]*)`));
    return match ? decodeURIComponent(match[1]) : null;
  } catch {
    return null;
  }
}

function setClientCookie(name, value) {
  try {
    document.cookie = `${name}=${encodeURIComponent(value)}; Path=/; Max-Age=${SEARCH_MODE_COOKIE_MAX_AGE}; SameSite=Lax`;
  } catch {
    // Browsers may block cookie writes in restricted/privacy contexts.
  }
}

function readClientSetting(name, fallback = null) {
  try {
    return window.localStorage.getItem(name) ?? fallback;
  } catch {
    return fallback;
  }
}

function writeClientSetting(name, value) {
  try {
    window.localStorage.setItem(name, value);
  } catch {
    // Keep the in-memory setting when persistent storage is unavailable.
  }
}

export default function HomePageClient({ initialData, initialProfile = null, initialSearchMode = 'and', initialGroupSituations = false, currentUserKey = 'anonymous' }) {
  const tutorialVideoRef = useRef(null);
  const [theme, setTheme] = useState('dark');
  const [highlightEnabled, setHighlightEnabled] = useState(true);
  const [searchMode, setSearchMode] = useState(VALID_SEARCH_MODES.has(initialSearchMode) ? initialSearchMode : 'and');
  // Kept in a cookie so the server renders the first list the same way.
  const [groupSituations, setGroupSituations] = useState(initialGroupSituations);
  const [translateEnabled, setTranslateEnabled] = useState(false);
  const [captionSearchEnabled, setCaptionSearchEnabled] = useState(false);
  const [captionRefreshKey, setCaptionRefreshKey] = useState(0);
  const [activeProfile, setActiveProfile] = useState(initialProfile);
  const [usageRefreshKey, setUsageRefreshKey] = useState(0);
  const [runTour, setRunTour] = useState(false);
  // 'full' = every step (from the ? button or for new users); 'whatsNew' = only the new features.
  const [tourKind, setTourKind] = useState('full');
  const [tourStepIndex, setTourStepIndex] = useState(0);
  // Which feature the tour is demoing with sample data: 'history' | 'presets' | 'notifications'.
  const [tourDemo, setTourDemo] = useState(null);
  const tourTimerRef = useRef(null);
  const tourUnionRef = useRef(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const settingsCloseTimerRef = useRef(null);
  const openSettings = () => {
    if (settingsCloseTimerRef.current) clearTimeout(settingsCloseTimerRef.current);
    setSettingsOpen(true);
  };
  const scheduleCloseSettings = () => {
    if (settingsCloseTimerRef.current) clearTimeout(settingsCloseTimerRef.current);
    settingsCloseTimerRef.current = setTimeout(() => setSettingsOpen(false), 250);
  };
  const [showTutorialModal, setShowTutorialModal] = useState(false);
  const [shouldRunTourAfterTutorial, setShouldRunTourAfterTutorial] = useState(false);
  const [isTutorialVideoPlaying, setIsTutorialVideoPlaying] = useState(false);
  const tutorialStorageKey = `hasSeenAdvancedTutorial:${currentUserKey || 'anonymous'}`;

  const baseTourSteps = [
    {
      target: '.tour-search-mode',
      title: 'Bước 1/9: Chế độ tìm kiếm',
      content: 'Chọn OR để tìm video khớp một trong các từ khoá, hoặc AND để chỉ lấy video khớp tất cả từ khoá. Đổi nút này không tự fetch lại dữ liệu.',
      disableBeacon: true,
    },
    {
      target: '.search-input',
      title: 'Bước 2/9: Nhập từ khoá',
      content: 'Nhập từ khoá rồi nhấn Enter hoặc dấu phẩy để tạo tag. Bấm nút tìm kiếm để áp dụng danh sách tag hiện tại.',
    },
    {
      target: '.tour-filter',
      title: 'Bước 3/9: Bộ lọc nâng cao',
      content: 'Mở bộ lọc để giới hạn kết quả theo lượt xem, ngày đăng hoặc kênh.',
    },
    {
      target: '.tour-profile',
      title: 'Bước 4/9: Usage Profile',
      content: 'Chọn profile để tự ẩn các video đã dùng. Dùng icon tròn rỗng màu đỏ để chuyển về trạng thái không dùng profile, hoặc vào “Quản lý profile” để tạo, sửa, sync và xoá profile.',
    },
    {
      target: '.tour-highlight',
      title: 'Bước 5/9: Highlight từ khoá',
      content: 'Bật/tắt highlight để làm nổi bật các từ khoá đang tìm trong tiêu đề và nội dung kết quả.',
    },
    {
      target: '.tour-translate',
      title: 'Bước 6/9: Dịch phân tích',
      content: 'Bật dịch rồi rê chuột vào phần phân tích/cốt truyện của video để xem bản dịch tiếng Việt.',
    },
    {
      target: '.tour-caption',
      title: 'Bước 7/9: Tìm trong phụ đề',
      content: 'Bật chế độ này để mở rộng tìm kiếm sang nội dung phụ đề/caption nếu video có dữ liệu caption.',
    },
    {
      target: '.tour-theme',
      title: 'Bước 8/9: Giao diện',
      content: 'Đổi nhanh giữa giao diện sáng và tối.',
    },
    {
      target: '.tour-add-channel',
      title: 'Bước 9/9: Thêm kênh mới',
      content: 'Gửi yêu cầu thêm kênh YouTube mới vào hệ thống để mở rộng nguồn tìm kiếm.',
    },
  ];
  const buildTourSteps = (kind) => (kind === 'whatsNew' ? WHATS_NEW_STEPS : [...baseTourSteps, ...EARLIER_FEATURE_STEPS, ...WHATS_NEW_STEPS])
    .map((step, index, list) => ({
      ...step,
      disableBeacon: true,
      title: `Bước ${index + 1}/${list.length}: ${step.title.replace(/^Bước \d+\/\d+: /, '')}`,
    }));
  const tourSteps = buildTourSteps(tourKind);
  const [demoNotifications] = useState(() => getDemoNotifications());

  useEffect(() => {
    document.documentElement.classList.toggle('tour-demo-active', Boolean(tourDemo));
  }, [tourDemo]);

  // Lay the invisible union box over the current step's elements before the browser paints,
  // so Joyride's spotlight covers all of them (demo panels open without animation).
  useLayoutEffect(() => {
    const box = tourUnionRef.current;
    if (!box) return;
    const selectors = tourDemo ? buildTourSteps(tourKind)[tourStepIndex]?.unionOf : null;
    const rects = (selectors || [])
      .flatMap((selector) => Array.from(document.querySelectorAll(selector)))
      .map((element) => element.getBoundingClientRect())
      .filter((rect) => rect.width > 0 && rect.height > 0);
    if (!rects.length) {
      Object.assign(box.style, { width: '0px', height: '0px' });
      return;
    }
    const left = Math.min(...rects.map((rect) => rect.left));
    const top = Math.min(...rects.map((rect) => rect.top));
    const right = Math.max(...rects.map((rect) => rect.right));
    const bottom = Math.max(...rects.map((rect) => rect.bottom));
    Object.assign(box.style, { left: `${left}px`, top: `${top}px`, width: `${right - left}px`, height: `${bottom - top}px` });
  // eslint-disable-next-line react-hooks/exhaustive-deps -- buildTourSteps only reads constants
  }, [tourDemo, tourKind, tourStepIndex, runTour]);
  const settingsShown = settingsOpen || (runTour && tourKind === 'full' && !tourDemo) || tourDemo === 'group';

  useEffect(() => {
    const savedTheme = readClientSetting('theme', 'dark');
    const savedHighlight = readClientSetting('highlightEnabled');
    const savedSearchMode = readClientSetting('searchMode');
    const cookieSearchMode = getCookieValue('searchMode');
    const savedTranslate = readClientSetting('translateEnabled');
    const savedCaptionSearch = readClientSetting('captionSearchEnabled');

    setTheme(savedTheme);
    document.documentElement.setAttribute('data-theme', savedTheme);

    if (savedHighlight !== null) setHighlightEnabled(savedHighlight === 'true');
    if (!VALID_SEARCH_MODES.has(cookieSearchMode) && VALID_SEARCH_MODES.has(savedSearchMode)) {
      setSearchMode(savedSearchMode);
      setClientCookie('searchMode', savedSearchMode);
    }
    if (savedTranslate !== null) setTranslateEnabled(savedTranslate === 'true');
    if (savedCaptionSearch !== null) setCaptionSearchEnabled(savedCaptionSearch === 'true');

    const hasSeenTour = readClientSetting('hasSeenTour');
    const hasSeenTutorial = readClientSetting(tutorialStorageKey);
    if (!hasSeenTutorial) {
      setShouldRunTourAfterTutorial(!hasSeenTour);
      setShowTutorialModal(true);
      return;
    }

    if (!hasSeenTour) {
      window.setTimeout(() => startGuidedTour('full'), 1000); // Wait for components to load
    } else if (!readClientSetting(WHATS_NEW_STORAGE_KEY)) {
      window.setTimeout(() => startGuidedTour('whatsNew'), 1000);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once per user; startGuidedTour only sets state
  }, [tutorialStorageKey]);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    writeClientSetting('theme', theme);
  }, [theme]);

  useEffect(() => {
    writeClientSetting('highlightEnabled', highlightEnabled);
  }, [highlightEnabled]);

  useEffect(() => {
    writeClientSetting('searchMode', searchMode);
    setClientCookie('searchMode', searchMode);
  }, [searchMode]);

  useEffect(() => {
    writeClientSetting('translateEnabled', translateEnabled);
  }, [translateEnabled]);

  useEffect(() => {
    writeClientSetting('captionSearchEnabled', captionSearchEnabled);
  }, [captionSearchEnabled]);

  const toggleTheme = () => {
    setTheme(prev => (prev === 'light' ? 'dark' : 'light'));
  };

  const toggleSearchMode = () => {
    setSearchMode(prev => (prev === 'or' ? 'and' : 'or'));
  };

  const toggleCaptionSearch = () => {
    setCaptionSearchEnabled(prev => !prev);
    setCaptionRefreshKey(prev => prev + 1);
  };

  // Starts the tour at step `index`, mounting its demo UI just before Joyride measures it.
  function showTourStep(kind, index) {
    const demo = buildTourSteps(kind)[index]?.demo || null;
    if (tourTimerRef.current) clearTimeout(tourTimerRef.current);
    setTourDemo(demo);
    setTourStepIndex(index);
    tourTimerRef.current = window.setTimeout(() => setRunTour(true), DEMO_SETTLE_MS);
  }

  function endGuidedTour(kind) {
    if (tourTimerRef.current) clearTimeout(tourTimerRef.current);
    setRunTour(false);
    setTourDemo(null);
    setTourStepIndex(0);
    if (kind === 'full') writeClientSetting('hasSeenTour', 'true');
    // Both tours end with the new-feature steps, so either one counts as seen.
    writeClientSetting(WHATS_NEW_STORAGE_KEY, 'true');
  }

  function startGuidedTour(kind) {
    setTourKind(kind);
    showTourStep(kind, 0);
  }

  const startTour = () => {
    setRunTour(false);
    setShouldRunTourAfterTutorial(true);
    setIsTutorialVideoPlaying(false);
    setShowTutorialModal(true);
  };

  const closeTutorialModal = () => {
    tutorialVideoRef.current?.pause();
    setIsTutorialVideoPlaying(false);
    setShowTutorialModal(false);
    writeClientSetting(tutorialStorageKey, 'true');

    if (shouldRunTourAfterTutorial) {
      setShouldRunTourAfterTutorial(false);
      window.setTimeout(() => startGuidedTour('full'), 450);
    } else if (!readClientSetting(WHATS_NEW_STORAGE_KEY)) {
      window.setTimeout(() => startGuidedTour('whatsNew'), 450);
    }
  };

  const toggleTutorialVideo = async () => {
    const video = tutorialVideoRef.current;
    if (!video) return;

    if (video.paused) {
      try {
        await video.play();
        setIsTutorialVideoPlaying(true);
      } catch (err) {
        console.error('Tutorial video play error:', err);
      }
    } else {
      video.pause();
      setIsTutorialVideoPlaying(false);
    }
  };

  const requestTutorialFullscreen = () => {
    const video = tutorialVideoRef.current;
    if (!video) return;

    if (video.requestFullscreen) {
      video.requestFullscreen();
    } else if (video.webkitRequestFullscreen) {
      video.webkitRequestFullscreen();
    }
  };

  const handleLogout = async () => {
    try {
      const res = await fetch('/api/auth/logout', { method: 'POST' });
      if (res.ok) {
        window.location.href = '/login';
      }
    } catch (err) {
      console.error('Logout error:', err);
    }
  };

  // Controlled tour: we move between steps ourselves so each step's demo UI opens first.
  const handleJoyrideCallback = ({ action, index, status, type }) => {
    if (status === 'finished' || status === 'skipped' || action === 'close') {
      endGuidedTour(tourKind);
      return;
    }
    if (type !== 'step:after' && type !== 'error:target_not_found') return;
    const next = index + (action === 'prev' ? -1 : 1);
    if (next < 0 || next >= tourSteps.length) {
      endGuidedTour(tourKind);
      return;
    }
    // Same render: the next demo UI mounts and Joyride moves to it without restarting.
    setTourDemo(tourSteps[next].demo || null);
    setTourStepIndex(next);
  };

  return (
    <div className="container search-page">
      {showTutorialModal && (
        <div className="tutorial-modal-overlay" onClick={closeTutorialModal}>
          <section className="tutorial-modal" aria-modal="true" role="dialog" aria-labelledby="advanced-tutorial-title" onClick={(event) => event.stopPropagation()}>
            <div className="tutorial-modal-header">
              <h2 id="advanced-tutorial-title">Hướng dẫn sử dụng nâng cao</h2>
              <button type="button" className="tutorial-modal-close" onClick={closeTutorialModal} aria-label="Đóng hướng dẫn">
                <X size={20} />
              </button>
            </div>

            <div className="tutorial-video-frame">
              <video
                ref={tutorialVideoRef}
                className="tutorial-video"
                src={ADVANCED_TUTORIAL_VIDEO_SRC}
                preload="metadata"
                playsInline
                controls
                onPlay={() => setIsTutorialVideoPlaying(true)}
                onPause={() => setIsTutorialVideoPlaying(false)}
                onEnded={() => setIsTutorialVideoPlaying(false)}
                onClick={toggleTutorialVideo}
              />
              {!isTutorialVideoPlaying && (
                <button type="button" className="tutorial-play-button" onClick={toggleTutorialVideo} aria-label="Phát video hướng dẫn">
                  <Play size={36} fill="currentColor" />
                </button>
              )}
              <button type="button" className="tutorial-fullscreen-button" onClick={requestTutorialFullscreen} aria-label="Xem toàn màn hình">
                <Maximize2 size={18} />
              </button>
            </div>
          </section>
        </div>
      )}

      <div ref={tourUnionRef} className="tour-union-target" aria-hidden="true" />
      <Joyride
        key={tourKind}
        steps={tourSteps}
        stepIndex={tourStepIndex}
        run={runTour}
        continuous={true}
        showSkipButton={true}
        showProgress={true}
        hideCloseButton={false}
        disableOverlayClose={false}
        disableCloseOnEsc={false}
        disableScrolling={true}
        disableScrollParentFix={true}
        scrollToFirstStep={false}
        spotlightPadding={8}
        callback={handleJoyrideCallback}
        styles={{
          options: {
            primaryColor: '#6366f1',
            zIndex: 10000,
            overlayColor: 'rgba(0, 0, 0, 0.7)',
          },
          tooltipContainer: {
            textAlign: 'left'
          },
          buttonNext: {
            borderRadius: '8px',
          },
          buttonBack: {
            marginRight: 10
          },
          buttonSkip: {
            color: '#94a3b8',
          }
        }}
        locale={{
          back: 'Quay lại',
          close: 'Đóng',
          last: 'Hoàn thành',
          next: 'Tiếp theo',
          nextLabelWithProgress: 'Tiếp theo ({step}/{steps})',
          skip: 'Bỏ qua',
        }}
      />
      <header className="header">
        <Link href="/" style={{ textDecoration: 'none', display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
          <img src="/logo.png" alt="Wevic Logo" style={{ width: '40px', height: '40px', borderRadius: '10px' }} />
          <h1>Deep Video Search</h1>
        </Link>

        <div className="header-actions">
          <div
            className={`header-settings ${settingsShown ? 'open' : ''}`}
            onMouseEnter={openSettings}
            onMouseLeave={scheduleCloseSettings}
            onFocus={openSettings}
            onBlur={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget)) scheduleCloseSettings();
            }}
          >
            <div className="header-settings-items" aria-hidden={!settingsShown}>
              <button
                type="button"
                className={`header-icon-btn tour-group ${groupSituations ? 'on' : ''}`}
                style={{ '--item-index': 6 }}
                onClick={() => {
                  setGroupSituations(!groupSituations);
                  setClientCookie('groupSituations', String(!groupSituations));
                }}
                aria-pressed={groupSituations}
                title={groupSituations ? "Hiện lại video trùng tình huống" : "Ẩn video trùng tình huống"}
              >
                <Layers size={22} />
              </button>
              <button
                type="button"
                className={`header-icon-btn tour-highlight ${highlightEnabled ? 'on' : ''}`}
                style={{ '--item-index': 5 }}
                onClick={() => setHighlightEnabled(!highlightEnabled)}
                title={highlightEnabled ? "Tắt Highlight" : "Bật Highlight"}
              >
                <Highlighter size={22} />
              </button>
              <button
                type="button"
                className={`header-icon-btn tour-translate ${translateEnabled ? 'on on-green' : ''}`}
                style={{ '--item-index': 4 }}
                onClick={() => setTranslateEnabled(!translateEnabled)}
                title={translateEnabled ? "Tắt Dịch Phân Tích" : "Bật Dịch Phân Tích (Hover 2s)"}
              >
                <Languages size={22} />
              </button>
              <button
                type="button"
                className={`header-icon-btn tour-caption ${captionSearchEnabled ? 'on on-amber' : ''}`}
                style={{ '--item-index': 3 }}
                onClick={toggleCaptionSearch}
                title={captionSearchEnabled ? "Tắt tìm trong Phụ đề" : "Bật tìm trong Phụ đề"}
              >
                <Captions size={22} />
              </button>
              <button type="button" className="header-icon-btn tour-theme" style={{ '--item-index': 2 }} onClick={toggleTheme} title="Đổi giao diện">
                {theme === 'light' ? <Moon size={22} /> : <Sun size={19} />}
              </button>
              <button type="button" className="header-icon-btn" style={{ '--item-index': 1 }} onClick={startTour} title="Xem hướng dẫn">
                <CircleHelp size={22} />
              </button>
              <button type="button" className="header-icon-btn danger" style={{ '--item-index': 0 }} onClick={handleLogout} title="Đăng xuất">
                <LogOut size={22} />
              </button>
            </div>
            <button
              type="button"
              className={`header-icon-btn header-settings-trigger ${settingsShown ? 'active' : ''}`}
              onClick={() => setSettingsOpen((value) => !value)}
              title="Cài đặt"
              aria-label="Cài đặt"
              aria-expanded={settingsShown}
            >
              <SlidersHorizontal size={22} />
            </button>
          </div>
          <NotificationBell demoItems={tourDemo === 'notifications' ? demoNotifications : null} />
        </div>
      </header>

      <main>
        <DataTable
          tourDemo={tourDemo}
          highlightEnabled={highlightEnabled}
          searchMode={searchMode}
          onToggleSearchMode={toggleSearchMode}
          translateEnabled={translateEnabled}
          captionSearchEnabled={captionSearchEnabled}
          hideUsedEnabled={true}
          groupSituations={groupSituations}
          activeProfile={activeProfile}
          profileControl={(
            <ProfileManager
              initialProfile={initialProfile}
              onActiveProfileChange={setActiveProfile}
              onUsageChanged={() => setUsageRefreshKey(prev => prev + 1)}
            />
          )}
          usageRefreshKey={usageRefreshKey}
          captionRefreshKey={captionRefreshKey}
          initialData={initialData}
        />
      </main>
    </div>
  );
}
