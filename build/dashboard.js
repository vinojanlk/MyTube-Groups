    import { initStorage, getAllGroups, createGroup, renameGroup, deleteGroup, addChannelToGroup, removeChannelFromGroup } from './storage.js';
    import { getAllChannels, addChannel, updateChannelWatched, getChannelWatchedVideos, getAllTags, createTag, addChannelToTag, removeChannelFromTag } from './storage.js';
    import { getAllPlaylists, addPlaylist, removePlaylist } from './storage.js';
    import { getSettings, updateSettings } from './storage.js';
    import { exportData, importData } from './storage.js';

    // DOM Elements
    const groupTree = document.getElementById('groupTree');
    const emptyGroups = document.getElementById('emptyGroups');
    const btnAddGroup = document.getElementById('btnAddGroup');
    const channelsTableBody = document.getElementById('channelsTableBody');
    const channelSearch = document.getElementById('channelSearch');
    const tagsFilter = document.getElementById('tagsFilter');
    const btnExport = document.getElementById('btnExport');
    const btnImport = document.getElementById('btnImport');
    const toggleHideWatched = document.getElementById('toggleHideWatched');
    const toggleHideWatchedLabel = document.getElementById('toggleHideWatchedLabel');
    const toggleDarkMode = document.getElementById('toggleDarkMode');
    const toggleDarkModeLabel = document.getElementById('toggleDarkModeLabel');
    let activeTagFilter = null;

    groupTree.addEventListener('click', async (event) => {
      const button = event.target.closest('.group-action-btn[data-action]');
      if (!button) return;

      if (button.dataset.action === 'rename') {
        await renameGroupPrompt(button.dataset.groupId);
      } else if (button.dataset.action === 'delete') {
        await deleteGroupConfirm(button.dataset.groupId);
      }
    });

    tagsFilter.addEventListener('click', (event) => {
      const chip = event.target.closest('.tag-filter-chip[data-tag-id]');
      if (chip) filterChannelsByTag(chip.dataset.tagId);
    });

    // Initialize
    await initStorage();
    await renderGroups();
    await renderChannels();
    await renderTagsFilter();
    await renderPlaylists();
    await renderSettings();

    // --- Groups ---
    btnAddGroup.addEventListener('click', async () => {
      const name = prompt('Enter group name:');
      if (name && name.trim()) {
        const groupId = await createGroup(name.trim());
        await renderGroups();
      }
    });

    async function renderGroups() {
      const groups = await getAllGroups();
      const allChannels = await getAllChannels();
      const allTags = await getAllTags();

      if (Object.keys(groups).length === 0) {
        groupTree.innerHTML = '';
        emptyGroups.style.display = 'block';
        return;
      }

      emptyGroups.style.display = 'none';

      // Build nested group structure
      const groupIds = Object.keys(groups);

      // Render each group with its channels
      let html = '';
      for (const groupId of groupIds) {
        const group = groups[groupId];
        const groupChannels = group.channels?.filter(cid => allChannels[cid]) || [];

        html += `
          <div class="group-item" data-group-id="${groupId}">
            <span class="group-item-name">${escapeHtml(group.name)}</span>
            <div class="group-item-actions">
              <button class="group-action-btn" data-action="rename" data-group-id="${groupId}" title="Rename">✎</button>
              <button class="group-action-btn" data-action="delete" data-group-id="${groupId}" title="Delete">×</button>
            </div>
          </div>`;

        // Add channels in this group
        for (const channelId of groupChannels) {
          const channel = allChannels[channelId];
          if (!channel) continue;

          const tags = channel.tags || [];
          const tagTags = tags
            .filter(tid => allTags[tid])
            .map(tid => `<span class="channel-tag ${allTags[tid].color.startsWith('#') ? 'active' : ''}" style="background: ${allTags[tid].color}; color: white">${escapeHtml(allTags[tid].name)}</span>`)
            .join(' ') || '';

          html += `
            <div class="group-add-channel" title="Add channel to group">
              <span>${escapeHtml(channel.title)}</span>
              <span class="tags">${tagTags}</span>
            </div>`;
        }
      }

      groupTree.innerHTML = html;
    }

    // Rename group prompt
    async function renameGroupPrompt(groupId) {
      const newName = prompt('Rename group:', (await getAllGroups())[groupId]?.name || '');
      if (newName && newName.trim()) {
        await renameGroup(groupId, newName.trim());
        await renderGroups();
      }
    }

    // Delete group confirm
    async function deleteGroupConfirm(groupId) {
      if (confirm('Are you sure you want to delete this group? Channels will be removed from this group but not deleted.')) {
        await deleteGroup(groupId);
        await renderGroups();
      }
    }

    // --- Channels ---
    async function renderChannels() {
      const channels = await getAllChannels();
      const groups = await getAllGroups();
      const tags = await getAllTags();

      if (Object.keys(channels).length === 0) {
        channelsTableBody.innerHTML = '<tr><td colspan="4" style="padding: 20px; text-align: center; color: var(--yt-text-secondary);">No channels added yet. Add channels from the Groups tab.</td></tr>';
        return;
      }

      let html = '';
      for (const [channelId, channel] of Object.entries(channels)) {
        const groupIds = channel.groups || [];
        const channelTagIds = Object.entries(tags)
          .filter(([, tag]) => (tag.channelIds || []).includes(channelId))
          .map(([tagId]) => tagId);
        const channelGroups = groupIds
          .filter(gid => groups[gid])
          .map(gid => `<span style="background: #673ab7; color: white; padding: 2px 6px; border-radius: 10px; font-size: 10px; margin: 2px;">${escapeHtml(groups[gid].name)}</span>`)
          .join(' ') || '';

        const watchedCount = channel.watched?.size || 0;
        const statusClass = watchedCount > 0 ? 'badge-muted' : 'badge-active';
        const statusText = watchedCount > 0 ? `${watchedCount} watched` : 'Active';

        html += `
          <tr data-channel-id="${channelId}" data-tag-ids="${channelTagIds.join(' ')}">
            <td class="channel-row">
              <div class="channel-icon">${channel.icon ? escapeHtml(channel.icon.substring(0,1)) : 'Y'}</div>
              <div class="channel-name">${escapeHtml(channel.title)}</div>
              <div class="channel-url">${channel.url || 'No URL'}...</div>
              <div class="channel-tags">${channelTagsHtml(channel, tags)}</div>
            </td>
            <td class="channel-url">${channel.url || ''}</td>
            <td class="channel-tags">${channelGroups}</td>
            <td><span class="status-badge ${statusClass}">${statusText}</span></td>
          </tr>`;
      }

      channelsTableBody.innerHTML = html;
      applyTagFilter();
    }

    function channelTagsHtml(channel, tags) {
      const channelTags = channel.tags || [];
      return channelTags
        .filter(tid => tags[tid])
        .map(tid => {
          const tag = tags[tid];
          const color = tag.color || '#845EC2';
          return `<span class="channel-tag" style="background: ${color}; color: ${isDarkColor(color) ? 'white' : '#1e1e1f'}">${escapeHtml(tag.name)}</span>`;
        })
        .join(' ') || '';
    }

    function isDarkColor(hexColor) {
      const color = hexColor.replace('#', '');
      const num = parseInt(color, 16);
      const r = (num >> 16) & 255;
      const g = (num >> 8) & 255;
      const b = num & 255;
      // Luminance calculation
      const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
      return luminance > 0.5;
    }

    // --- Tags Filter ---
    async function renderTagsFilter() {
      const tags = await getAllTags();
      const channels = await getAllChannels();

      if (Object.keys(tags).length === 0) {
        tagsFilter.innerHTML = '';
        return;
      }

      let html = '';
      for (const [tagId, tag] of Object.entries(tags)) {
        const channelCount = (tag.channelIds || []).filter(cid => channels[cid]).length;
        html += `
          <div class="tag-filter-chip${tagId === activeTagFilter ? ' active' : ''}" data-tag-id="${tagId}" style="flex: 1;">
            ${escapeHtml(tag.name)} (${channelCount})
          </div>`;
      }

      tagsFilter.innerHTML = html;
    }

    function filterChannelsByTag(tagId) {
      activeTagFilter = activeTagFilter === tagId ? null : tagId;
      for (const chip of tagsFilter.querySelectorAll('.tag-filter-chip')) {
        chip.classList.toggle('active', chip.dataset.tagId === activeTagFilter);
      }
      applyTagFilter();
    }

    function applyTagFilter() {
      for (const row of channelsTableBody.querySelectorAll('tr[data-channel-id]')) {
        const tagIds = row.dataset.tagIds.split(' ');
        row.hidden = activeTagFilter !== null && !tagIds.includes(activeTagFilter);
      }
    }

    // --- Playlists ---
    async function renderPlaylists() {
      const playlists = await getAllPlaylists();
      const groups = await getAllGroups();
      const tags = await getAllTags();

      const tbody = document.getElementById('playlistsTableBody');

      if (Object.keys(playlists).length === 0) {
        tbody.innerHTML = '<tr><td colspan="3" style="padding: 20px; text-align: center; color: var(--yt-text-secondary);">No playlists added yet.</td></tr>';
        return;
      }

      let html = '';
      for (const [playlistId, playlist] of Object.entries(playlists)) {
        const groupNames = (playlist.groupIds || []).map(gid => groups[gid]?.name || '').filter(Boolean).join(', ') || '-';
        const tagNames = (playlist.tagIds || []).map(tid => tags[tid]?.name || '').filter(Boolean).join(', ') || '-';

        html += `
          <tr data-playlist-id="${playlistId}">
            <td class="playlists-cell">
              <div class="playlist-name">${escapeHtml(playlist.title)}</div>
              <div class="playlists-cell playlists-url">${escapeHtml(playlist.url || '')}</div>
            </td>
            <td>
              <div>Groups: ${groupNames}</div>
              <div>Tags: ${tagNames}</div>
            </td>
          </tr>`;
      }

      tbody.innerHTML = html;
    }

    // --- Settings ---
    async function renderSettings() {
      const settings = await getSettings();

      // Auto-fetch interval
      const intervalSelect = document.querySelector('#section-settings select[value="' + settings.autoFetchInterval + '"]');
      if (intervalSelect) {
        intervalSelect.selected = true;
      }

      // Hide watched toggle
      const hideWatchedChecked = settings.hideWatchedByDefault !== false;
      toggleHideWatchedLabel.textContent = hideWatchedChecked ? 'Hide watched' : 'Show watched';
      toggleHideWatched.classList.toggle('active', hideWatchedChecked);

      // Dark mode toggle
      const darkModeEnabled = settings.darkMode !== false;
      toggleDarkModeLabel.textContent = darkModeEnabled ? 'Disable dark mode' : 'Enable dark mode';
      toggleDarkMode.classList.toggle('active', darkModeEnabled);
    }
