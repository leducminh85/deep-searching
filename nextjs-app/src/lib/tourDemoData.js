/**
 * Sample data shown by the guided tour. It only lives in component props while a tour step
 * is open: nothing here is saved to the user's history, presets or notifications.
 */

export const DEMO_SEARCH_HISTORY = [
    { id: 'demo-h1', mode: 'and', terms: ['revenge', 'neighbor', 'HOA'] },
    { id: 'demo-h2', mode: 'ai', terms: [], topic: 'Chuyện trả thù hàng xóm khó chịu' },
    { id: 'demo-h3', mode: 'or', terms: ['dine & dash', 'karen', 'entitled'] },
    { id: 'demo-h4', mode: 'and', terms: ['cheating husband', 'divorce'] },
    { id: 'demo-h5', mode: 'or', terms: ['wedding drama', 'mother in law'] },
];

export const DEMO_FILTER_PRESETS = [
    {
        id: 'demo-p1',
        name: 'Viral tuần này',
        filters: { minViews: '100000', maxViews: '', datePresetDays: 7, startDate: '', endDate: '', selectedChannels: null },
    },
    {
        id: 'demo-p2',
        name: 'Kênh Reddit stories',
        filters: { minViews: '', maxViews: '', datePresetDays: 30, startDate: '', endDate: '', selectedChannels: Array.from({ length: 12 }, (_, i) => `demo-${i}`) },
    },
    {
        id: 'demo-p3',
        name: 'Video ít view để remake',
        filters: { minViews: '1000', maxViews: '20000', datePresetDays: null, startDate: '', endDate: '', selectedChannels: null },
    },
];

export function getDemoNotifications(now = Date.now()) {
    const ago = (minutes) => new Date(now - minutes * 60000).toISOString();
    return [
        { id: 'demo-n1', type: 'channel_added', title: 'Đã thêm kênh mới: Reddit Revenge Stories', body: '1.240 video đã được đưa vào kho tìm kiếm.', sent_at: ago(5), read: false },
        { id: 'demo-n2', type: 'request_approved', title: 'Yêu cầu thêm kênh của bạn đã được duyệt', body: 'Kênh "Mr. Nightmare" đang được đồng bộ.', sent_at: ago(120), read: false },
        { id: 'demo-n3', type: 'admin', title: 'Cập nhật: lịch sử tìm kiếm và bộ lọc đã lưu', body: 'Bấm nút ? trong menu Cài đặt để xem lại hướng dẫn.', sent_at: ago(60 * 26), read: false },
        { id: 'demo-n4', type: 'channel_added', title: 'Đã thêm kênh mới: Two Sentence Horror', body: '312 video đã được đưa vào kho tìm kiếm.', sent_at: ago(60 * 24 * 3), read: true },
    ];
}

// A real situation from the library (group 19516): three channels reuse the same bank
// bodycam footage. Shown opened under "2 video trùng".
const demoVideo = (id, title, channel, views, date, summary) => ({
    'Title': title,
    'URL': `https://www.youtube.com/watch?v=${id}`,
    'Channel Name': channel,
    'Views': views,
    'Date Published': date,
    'Thumbnail': `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
    'Summary': summary,
    'Video Key': `yt:${id}`,
    'Channel Status': 'normal',
    'Used': false,
    'Duplicate Count': 0,
    'Situation Id': null,
});

export const DEMO_DUPLICATE_SITUATION = {
    main: {
        ...demoVideo('JN5qsOK8158', 'Woman Caught Depositing $50K Fake Check — Then Punches Cop!', 'Body Cam Stories', 539078, '2025-05-16T22:00:15.000Z',
            '1. EXECUTIVE OVERVIEW The video documents a tense bank encounter in Lake Charles, Louisiana, where a woman is accused of attempting to deposit a counterfeit $50,000 check. The situation escalates into a physical altercation with a police officer, leading to her arrest and charges of fraud and battery.'),
        'Duplicate Count': 2,
        'Situation Id': 'tour-demo',
    },
    duplicates: [
        demoVideo('tZRoLi7OCmA', 'Entitled Brat Punches Cop After Depositing Fake $50,000 Check in Her Bank Account', 'Lens Of Law - Police Bodycam Videos', 692966, '2025-11-06T18:15:03.000Z',
            '1. MAIN STORY: A tense scene unfolded at a bank in Lake Charles, where a 23-year-old woman was confronted by detectives investigating a counterfeit check worth over $50,000. The situation escalated when she refused to comply and struck the detective in the face.'),
        demoVideo('xW8P1X93Bmc', 'She Deposited $55,000 in Fake Checks Then Punched the Cop... Instantly Regret It', 'Case Exposed Legal TV', 640535, '2026-08-20T13:25:17.000Z',
            'EXECUTIVE OVERVIEW The video documents a tense encounter between a woman suspected of bank fraud and law enforcement officers at a credit union in Lake Charles, Louisiana. It escalated into an arrest for battery on a police officer and resisting arrest.'),
    ],
};
