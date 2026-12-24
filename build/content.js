// content.js - Content script for YouTube.com injection
// This script runs on YouTube pages and provides:
// - Dark mode button in toolbar
// - Open extension dashboard on click
// - Dim/hide videos based on watched list from storage

// Wait for storage to be initialized
let storageInitialized = false;
let watchedVideos = new Set();
let channelsData = {};

document.addEventListener('DOMContentLoaded', async () => {
  // Wait briefly for background script to initialize storage
  await new Promise(resolve => setTimeout(resolve, 500));
  
  // Load watched videos from storage
  try {
    const channels = await chrome.storage.local.get('myTubeGroupsData');
    const data = channels['myTubeGroupsData'] || {};
    channelsData = data.channels || {};
    
    // Build a set of all watched video IDs across all channels
    for (const [channelId, channel] of Object.entries(channelsData)) {
      if (channel.watched && channel.watched instanceof Set) {
        channel.watched.forEach(id => watchedVideos.add(id));
      }
    }
  } catch (e) {
    console.log('Could not load watched videos:', e);
  }

  initYouTubeObservers();
});

// Initialize YouTube observers and UI
function initYouTubeObservers() {
  // Check if we're on a video page or channel page
  const isVideoPage = location.pathname.startsWatch('/watch');
  const isChannelPage = location.pathname.startsWith('/@') || location.pathname.startsWith('/channel/');

  if (isVideoPage) {
    initVideoPage();
  } else if (isChannelPage) {
    initChannelPage();
  }

  // Create dark mode toggle button
  createDarkModeButton();

  // Set up mutation observer to watch for new videos
  const observer = new MutationObserver(handleMutations);
  observer.observe(document.body, {
    childList: true,
    subtree: true
  });
}

// Create dark mode toggle button in YouTube toolbar
function createDarkModeButton() {
  // YouTube dark mode button - place it near the avatar/profile area
  const style = document.createElement('style');
  style.textContent = `
    .my-tube-dark-toggle {
      position: relative;
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 8px 12px;
      background: var(--yt-chip-background);
      border: 1px solid #37373d;
      border-radius: 20px;
      font-family: Roboto, Arial, sans-serif;
      font-size: 13px;
      color: var(--yt-text-primary);
      cursor: pointer;
      transition: all 0.2s;
      z-index: 999999;
    }
    .my-tube-dark-toggle:hover {
      background: #3a3a42;
    }
    .my-tube-dark-toggle.active {
      background: #ff0000;
      color: white;
    }
    .my-tube-dark-toggle .toggle-thumb {
      width: 18px;
      height: 18px;
      flex-shrink: 0;
      background: #37373d;
      border-radius: 50%;
      transition: background 0.2s;
    }
    .my-tube-dark-toggle.active .toggle-thumb {
      background: white;
    }
  `;
  document.head.appendChild(style);

  // Check if button already exists (prevent duplicates)
  if (document.querySelector('.my-tube-dark-toggle')) return;

  const btn = document.createElement('div');
  btn.className = 'my-tube-dark-toggle';
  btn.innerHTML = `
    <svg class="toggle-thumb" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
      <line x1="5" y1="12" x2="12" y2="5"/>
      <line x1="12" y1="5" x2="5" y2="12"/>
    </svg>
    <span>Dark Mode</span>
  `;

  // Insert after the upload button or near the creator tools
  const toastElements = document.querySelectorAll('[id^="toast"]');
  if (toastElements.length > 0) {
    toastElements[0].parentElement.insertBefore(btn, toastElements[0]);
  } else {
    // Fallback: insert near the profile menu
    const profileMenu = document.querySelector('[aria-label="'])] || document.body;
    // Try to find a reasonable insertion point
    const styleBtn = btn;
    document.body.appendChild(styleBtn);
  }

  btn.addEventListener('click', toggleExtensionDarkMode);
}

// Toggle extension dark mode
async function toggleExtensionDarkMode() {
  try {
    const currentSettings = await chrome.storage.local.get('myTubeGroupsData');
    const data = currentSettings['myTubeGroupsData'] || {};
    const currentDarkMode = data.settings?.darkMode !== false;
    
    const newDarkMode = !currentDarkMode;
    await chrome.storage.local.set({
      'myTubeGroupsData': {
        ...data,
        settings: {
          ...data.settings,
          darkMode: newDarkMode
        }
      }
    });
    
    // Update UI
    const btn = event.currentTarget;
    btn.classList.toggle('active', newDarkMode);
    
    // Apply dark mode to YouTube page
    document.body.classList.toggle('yt-dark-mode', newDarkMode);
    
    // Dispatch event so other parts of the page can react
    document.dispatchEvent(new CustomEvent('myTubeDarkModeToggled', { detail: { darkMode: newDarkMode } }));
  } catch (e) {
    console.error('Error toggling dark mode:', e);
  }
}

// Handle mutations (new videos appearing)
function handleMutations(mutations) {
  // Re-apply watched video dimming after DOM changes
  applyWatchedVideoDimming();
}

// Apply dim/hide to videos based on watched list
function applyWatchedVideoDimming() {
  const videos = document.querySelectorAll('.ytd-video-renderer');
  
  videos.forEach(video => {
    const videoId = video.dataset.videoId;
    if (!videoId) return;
    
    const isWatched = watchedVideos.has(videoId);
    const titleElement = video.querySelector('#video-title');
    
    if (isWatched) {
      // Dim the video
      video.style.opacity = '0.5';
      video.style.textDecoration = 'line-through';
      
      // Add watched badge if not present
      if (!video.querySelector('.my-tube-watched-badge')) {
        const badge = document.createElement('span');
        badge.className = 'my-tube-watched-badge';
        badge.style.cssText = `
          position: absolute;
          top: 8px;
          right: 8px;
          background: #ff0000;
          color: white;
          padding: 2px 6px;
          border-radius: 10px;
          font-size: 10px;
          z-index: 100;
        `;
        badge.textContent = 'Watched';
        video.style.position = 'relative';
        video.insertBefore(badge, video.firstChild);
      }
    } else {
      // Show normally
      video.style.opacity = '';
      video.style.textDecoration = '';
      
      // Remove watched badge
      const existingBadge = video.querySelector('.my-tube-watched-badge');
      if (existingBadge) {
        existingBadge.remove();
      }
    }
  });
}

// Mark video as watched when clicked
function initVideoPage() {
  const videos = document.querySelectorAll('.ytd-video-renderer:not(.my-tube-watched)');
  
  videos.forEach(video => {
    const videoId = video.dataset.videoId;
    if (!videoId) return;
    
    // Make video clickable to mark as watched
    video.style.cursor = 'pointer';
    video.style.userSelect = 'none';
    
    video.addEventListener('click', async (e) => {
      // Don't trigger if clicking on title or thumbnail links
      if (e.target.closest('a') || e.target.closest('#thumbnail')) return;
      
      // Mark as watched
      try {
        await chrome.storage.local.get('myTubeGroupsData');
        // This would need background script communication
        // For now, just update local state
        watchedVideos.add(videoId);
        
        // Update storage via background
        chrome.runtime.sendMessage({
          type: 'mark-watched',
          videoId: videoId
        });
        
        // Apply immediate dimming
        video.style.opacity = '0.5';
        video.style.textDecoration = 'line-through';
        
        // Add watched badge
        if (!video.querySelector('.my-tube-watched-badge')) {
          const badge = document.createElement('span');
          badge.className = 'my-tube-watched-badge';
          badge.style.cssText = `
            position: absolute;
            top: 8px;
            right: 8px;
            background: #ff0000;
            color: white;
            padding: 2px 6px;
            border-radius: 10px;
            font-size: 10px;
            z-index: 100;
          `;
          badge.textContent = 'Watched';
          video.style.position = 'relative';
          video.insertBefore(badge, video.firstChild);
        }
      } catch (e) {
        console.error('Error marking watched:', e);
      }
    });
  });
}

// Mark channel page videos as watched
function initChannelPage() {
  const videoElements = document.querySelectorAll('.ytd-rich-grid-renderer .ytd-video-renderer');
  
  videoElements.forEach(video => {
    const videoId = video.dataset.videoId;
    if (!videoId) return;
    
    // Check if already watched
    if (watchedVideos.has(videoId)) {
      video.style.opacity = '0.5';
      video.style.textDecoration = 'line-through';
    }
  });
}

// Message handler for mark-watched from background
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === 'mark-watched-response') {
    const { videoId, watched } = message;
    if (watched) {
      watchedVideos.add(videoId);
      applyWatchedVideoDimming();
    }
  }
});

// Helper: escape HTML
function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}