import { NextResponse } from 'next/server';
import { requireAdmin } from '../../../../lib/adminAuth';
import { getPerformanceStats } from '../../../../lib/siteMetrics';
import { getCloudBackupStatus } from '../../../../lib/cloudBackupTask';
import { getDailyUpdateStatus } from '../../../../lib/dailyUpdateTask';

export const runtime = 'nodejs';

export async function GET(request) {
    const unauthorized = await requireAdmin();
    if (unauthorized) return unauthorized;

    try {
        const { searchParams } = new URL(request.url);
        const stats = await getPerformanceStats({
            days: Number(searchParams.get('days') || 30),
            timeZone: searchParams.get('tz'),
        });
        const daily = getDailyUpdateStatus(0);
        const backup = getCloudBackupStatus();

        return NextResponse.json({
            ...stats,
            jobs: {
                daily_update: {
                    status: daily.status,
                    started_at: daily.started_at,
                    finished_at: daily.finished_at,
                    error: daily.error,
                },
                cloud_backup: {
                    running: backup.running,
                    enabled: backup.enabled,
                    last: backup.last,
                },
            },
        });
    } catch (err) {
        return NextResponse.json({ error: err.message || 'Không thể tải số liệu hiệu suất' }, { status: 500 });
    }
}
