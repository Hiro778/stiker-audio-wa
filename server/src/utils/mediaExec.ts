import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { AppError } from './errors.js';

const execFileAsync = promisify(execFile);

export interface ProbeStream {
  codec_type?: string;
  codec_name?: string;
  channels?: number;
  width?: number;
  height?: number;
  duration?: string;
}

export interface ProbeResult {
  streams: ProbeStream[];
  format: {
    duration?: string;
    format_name?: string;
    size?: string;
  };
}

export async function runFfmpeg(args: string[]): Promise<{ stdout: Buffer; stderr: string }> {
  try {
    const { stdout, stderr } = await execFileAsync('ffmpeg', args, {
      encoding: 'buffer',
      maxBuffer: 25 * 1024 * 1024,
      windowsHide: true,
    });
    return {
      stdout,
      stderr: stderr.toString('utf8'),
    };
  } catch (err) {
    const e = err as { stderr?: Buffer | string; message?: string };
    const stderrText = Buffer.isBuffer(e.stderr) ? e.stderr.toString('utf8') : (e.stderr ?? '');
    throw new AppError(400, 'FFMPEG_FAILED', 'Gagal memproses media menggunakan FFmpeg.', {
      detail: stderrText.slice(-400) || e.message,
    });
  }
}

export async function probeMedia(filePath: string): Promise<ProbeResult> {
  try {
    const { stdout } = await execFileAsync(
      'ffprobe',
      ['-v', 'quiet', '-print_format', 'json', '-show_format', '-show_streams', filePath],
      { encoding: 'utf8', maxBuffer: 4 * 1024 * 1024, windowsHide: true },
    );
    return JSON.parse(stdout) as ProbeResult;
  } catch (err) {
    throw new AppError(400, 'MEDIA_PROBE_FAILED', 'File media tidak dapat dibaca atau rusak.', {
      detail: err instanceof Error ? err.message : String(err),
    });
  }
}
