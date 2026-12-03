'use client';

import React, { useRef, useState, useEffect } from 'react';
import Link from 'next/link';
import { Sun, Moon, Highlighter, LogOut, Languages, Captions, CircleHelp, X, Play, Maximize2, SlidersHorizontal } from 'lucide-react';
import NotificationBell from '../components/NotificationBell';
import dynamic from 'next/dynamic';
import DataTable from '../components/DataTable';
import ProfileManager from '../components/ProfileManager';

const Joyride = dynamic(() => import('react-joyride'), { ssr: false });
const VALID_SEARCH_MODES = new Set(['and', 'or']);
const SEARCH_MODE_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;
const ADVANCED_TUTORIAL_VIDEO_SRC = '/toturial.mp4';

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

export default function HomePageClient({ initialData, initialProfile = null, initialSearchMode = 'and', currentUserKey = 'anonymous' }) {
  const tutorialVideoRef = useRef(null);
  const [theme, setTheme] = useState('dark');
  const [highlightEnabled, setHighlightEnabled] = useState(true);
  const [searchMode, setSearchMode] = useState(VALID_SEARCH_MODES.has(initialSearchMode) ? initialSearchMode : 'and');
  const [translateEnabled, setTranslateEnabled] = useState(false);
  const [captionSearchEnabled, setCaptionSearchEnabled] = useState(false);
  const [captionRefreshKey, setCaptionRefreshKey] = useState(0);
  const [activeProfile, setActiveProfile] = useState(initialProfile);
  const [usageRefreshKey, setUsageRefreshKey] = useState(0);
  const [runTour, setRunTour] = useState(false);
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

  const tourSteps = [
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
      window.setTimeout(() => setRunTour(true), 1000); // Wait for components to load
    }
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
      window.setTimeout(() => setRunTour(true), 450);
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

  const handleJoyrideCallback = (data) => {
    const { status } = data;
    const finishedStatuses = ['finished', 'skipped'];
    if (finishedStatuses.includes(status)) {
      setRunTour(false);
      writeClientSetting('hasSeenTour', 'true');
    }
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

      <Joyride
        steps={tourSteps}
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
            className={`header-settings ${settingsOpen || runTour ? 'open' : ''}`}
            onMouseEnter={openSettings}
            onMouseLeave={scheduleCloseSettings}
            onFocus={openSettings}
            onBlur={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget)) scheduleCloseSettings();
            }}
          >
            <div className="header-settings-items" aria-hidden={!(settingsOpen || runTour)}>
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
              className={`header-icon-btn header-settings-trigger ${settingsOpen || runTour ? 'active' : ''}`}
              onClick={() => setSettingsOpen((value) => !value)}
              title="Cài đặt"
              aria-label="Cài đặt"
              aria-expanded={settingsOpen || runTour}
            >
              <SlidersHorizontal size={22} />
            </button>
          </div>
          <NotificationBell />
        </div>
      </header>

      <main>
        <DataTable
          highlightEnabled={highlightEnabled}
          searchMode={searchMode}
          onToggleSearchMode={toggleSearchMode}
          translateEnabled={translateEnabled}
          captionSearchEnabled={captionSearchEnabled}
          hideUsedEnabled={true}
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
