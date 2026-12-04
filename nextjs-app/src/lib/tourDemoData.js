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
