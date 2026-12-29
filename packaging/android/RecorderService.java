package io.github.milfyfk.monocut;

import android.app.*;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.hardware.display.DisplayManager;
import android.hardware.display.VirtualDisplay;
import android.media.*;
import android.media.projection.MediaProjection;
import android.media.projection.MediaProjectionManager;
import android.os.*;
import android.util.DisplayMetrics;
import android.view.Surface;
import android.view.WindowManager;
import java.io.File;
import java.nio.ByteBuffer;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONException;
import org.json.JSONObject;

/** Records the screen with the video encoder of the phone while other apps are in front. */
public final class RecorderService extends Service {
    static final String START = "start", STOP = "stop", PAUSE = "pause", MARK = "mark";
    private static final int NOTE = 7, RATE = 48000, BLOCK = 1024;
    /** What the editor hears about: started, paused, going on, stopped, failed. */
    interface Listener { void heard(JSONObject news); }
    static volatile Listener listener;
    static volatile RecorderService running;

    private final Object lock = new Object();
    private final List<Long> marks = new ArrayList<>();
    private JSONObject wish = new JSONObject();
    private HandlerThread thread;
    private MediaProjection projection;
    private VirtualDisplay display;
    private MediaCodec video, audio;
    private MediaMuxer muxer;
    private AudioRecord mic, inner;
    private Thread sound;
    private File file;
    private int videoTrack = -1, audioTrack = -1, width, height;
    private MediaFormat videoFormat, audioFormat;
    private boolean started, wantsKey = true, ended, hasAudio, allSeen;
    private volatile boolean paused, stopping;
    /** All times in microseconds of the clock that never jumps. */
    private long origin = -1, pausedAt, lastVideo = -1, lastAudio = -1, finish, stopAt = Long.MAX_VALUE, askedKey;
    /** From when to when nothing was recorded. */
    private final List<long[]> breaks = new ArrayList<>();

    static File folder(Context c) {
        File f = new File(c.getFilesDir(), "recordings");
        f.mkdirs();
        return f;
    }
    @Override public IBinder onBind(Intent intent) { return null; }

    @Override public int onStartCommand(Intent intent, int flags, int id) {
        String what = intent == null ? STOP : intent.getAction();
        if (START.equals(what) && running == null) {
            running = this;
            try {
                wish = new JSONObject(intent.getStringExtra("wish"));
                begin(intent.getIntExtra("result", 0), intent.getParcelableExtra("data"));
            } catch (Exception e) { fail(e); }
        } else if (STOP.equals(what)) {
            if (running == this) end(null); else stopSelf();
        } else if (PAUSE.equals(what)) pause();
        else if (MARK.equals(what)) mark();
        return START_NOT_STICKY;
    }

    private static long now() { return System.nanoTime() / 1000; }
    /** Where a moment lies in the file, or -1 when it was not recorded. Encoders deliver late, so the moment
        decides and not the time of delivery. Called with the lock held. */
    private long place(long at) {
        if (origin < 0 || at < origin || at > stopAt || (paused && at >= pausedAt)) return -1;
        long gone = 0;
        for (long[] b : breaks) {
            if (at >= b[1]) gone += b[1] - b[0];
            else if (at >= b[0]) return -1;
        }
        return at - origin - gone;
    }

    private void begin(int result, Intent data) throws Exception {
        boolean useMic = wish.optBoolean("mic"), useInner = wish.optBoolean("inner") && Build.VERSION.SDK_INT >= 29;
        Notification note = note();
        if (Build.VERSION.SDK_INT >= 30)
            startForeground(NOTE, note, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION
                | (useMic ? ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE : 0));
        else if (Build.VERSION.SDK_INT == 29) startForeground(NOTE, note, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION);
        else startForeground(NOTE, note);
        thread = new HandlerThread("recorder");
        thread.start();
        Handler handler = new Handler(thread.getLooper());
        projection = ((MediaProjectionManager) getSystemService(MEDIA_PROJECTION_SERVICE)).getMediaProjection(result, data);
        projection.registerCallback(new MediaProjection.Callback() {
            @Override public void onStop() { new Handler(Looper.getMainLooper()).post(() -> end(null)); }
        }, handler);

        DisplayMetrics screen = new DisplayMetrics();
        ((WindowManager) getSystemService(WINDOW_SERVICE)).getDefaultDisplay().getRealMetrics(screen);
        file = new File(folder(this), System.currentTimeMillis() + ".mp4");
        muxer = new MediaMuxer(file.getPath(), MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4);
        if (useMic || useInner) openSound(useMic, useInner);
        openVideo(screen, handler);
        Surface surface = video.createInputSurface();
        video.start();
        display = projection.createVirtualDisplay("monoCut", width, height, screen.densityDpi,
            DisplayManager.VIRTUAL_DISPLAY_FLAG_AUTO_MIRROR, surface, null, handler);
        if (hasAudio) {
            sound = new Thread(this::hear, "recorder sound");
            sound.setPriority(Thread.MAX_PRIORITY);
            sound.start();
        }
        tell("started", null);
    }

    /** The wished size first, then smaller ones, until the encoder of this phone takes it. */
    private void openVideo(DisplayMetrics screen, Handler handler) throws Exception {
        int fps = Math.max(10, Math.min(120, wish.optInt("fps", 60)));
        String type = wish.optString("codec", "h264").equals("hevc") ? MediaFormat.MIMETYPE_VIDEO_HEVC : MediaFormat.MIMETYPE_VIDEO_AVC;
        int edge = Math.min(screen.widthPixels, screen.heightPixels), wished = wish.optInt("short", 0);
        int first = wished > 0 ? Math.min(wished, edge) : edge;
        Exception last = null;
        for (int small : new int[]{first, Math.min(first, 1080), Math.min(first, 720), 480}) {
            for (int speed : new int[]{fps, Math.min(fps, 30)}) {
                double k = (double) small / edge;
                // Many encoders of phones only take blocks of 16.
                width = Math.max(16, (int) Math.round(screen.widthPixels * k / 16) * 16);
                height = Math.max(16, (int) Math.round(screen.heightPixels * k / 16) * 16);
                MediaFormat f = MediaFormat.createVideoFormat(type, width, height);
                f.setInteger(MediaFormat.KEY_COLOR_FORMAT, MediaCodecInfo.CodecCapabilities.COLOR_FormatSurface);
                f.setInteger(MediaFormat.KEY_FRAME_RATE, speed);
                f.setInteger(MediaFormat.KEY_BIT_RATE, (int) Math.max(1e6, Math.min(1.2e8, wish.optDouble("bits", 12) * width * height * speed / 60)));
                f.setInteger(MediaFormat.KEY_I_FRAME_INTERVAL, 2);
                // A still screen sends nothing by itself.
                f.setLong(MediaFormat.KEY_REPEAT_PREVIOUS_FRAME_AFTER, 100000);
                f.setInteger(MediaFormat.KEY_COLOR_STANDARD, MediaFormat.COLOR_STANDARD_BT709);
                f.setInteger(MediaFormat.KEY_COLOR_RANGE, MediaFormat.COLOR_RANGE_LIMITED);
                f.setInteger(MediaFormat.KEY_COLOR_TRANSFER, MediaFormat.COLOR_TRANSFER_SDR_VIDEO);
                try {
                    video = MediaCodec.createEncoderByType(type);
                    video.setCallback(new MediaCodec.Callback() {
                        @Override public void onInputBufferAvailable(MediaCodec c, int i) { }
                        @Override public void onOutputBufferAvailable(MediaCodec c, int i, MediaCodec.BufferInfo info) { seen(c, i, info); }
                        @Override public void onError(MediaCodec c, MediaCodec.CodecException e) { new Handler(Looper.getMainLooper()).post(() -> end(e)); }
                        @Override public void onOutputFormatChanged(MediaCodec c, MediaFormat now) {
                            synchronized (lock) { videoFormat = now; startFile(); }
                        }
                    }, handler);
                    video.configure(f, null, null, MediaCodec.CONFIGURE_FLAG_ENCODE);
                    return;
                } catch (Exception e) {
                    last = e;
                    if (video != null) video.release();
                    video = null;
                }
            }
        }
        throw last == null ? new IllegalStateException("No video encoder") : last;
    }

    /** The file begins when the encoders have described themselves. Called with the lock held. */
    private void startFile() {
        if (started || videoFormat == null || (hasAudio && audioFormat == null)) return;
        videoTrack = muxer.addTrack(videoFormat);
        if (hasAudio) audioTrack = muxer.addTrack(audioFormat);
        muxer.start();
        started = true;
        if (video != null) key();
    }
    private void key() {
        Bundle b = new Bundle();
        b.putInt(MediaCodec.PARAMETER_KEY_REQUEST_SYNC_FRAME, 0);
        askedKey = now();
        try { video.setParameters(b); } catch (IllegalStateException ignored) { }
    }

    private void seen(MediaCodec c, int i, MediaCodec.BufferInfo info) {
        try {
            synchronized (lock) {
                boolean key = (info.flags & MediaCodec.BUFFER_FLAG_KEY_FRAME) != 0;
                boolean config = (info.flags & MediaCodec.BUFFER_FLAG_CODEC_CONFIG) != 0;
                if (started && origin < 0 && key) origin = info.presentationTimeUs;
                long at = config || info.size == 0 ? -1 : place(info.presentationTimeUs);
                // After a left out picture the next ones have nothing to build on until a whole one comes.
                if (at < 0 && !config) wantsKey = true;
                // A slow encoder may have spent the last request on a picture from the break.
                if (at >= 0 && wantsKey && !key && now() - askedKey > 300000) key();
                if (started && !ended && at >= 0 && (key || !wantsKey)) {
                    wantsKey = false;
                    info.presentationTimeUs = lastVideo = Math.max(at, lastVideo + 1);
                    ByteBuffer data = c.getOutputBuffer(i);
                    if (data != null) muxer.writeSampleData(videoTrack, data, info);
                }
            }
            c.releaseOutputBuffer(i, false);
            if ((info.flags & MediaCodec.BUFFER_FLAG_END_OF_STREAM) != 0) synchronized (lock) { allSeen = true; lock.notifyAll(); }
        } catch (IllegalStateException e) {
            // Stopping and the last pictures can meet here.
            if (!stopping) new Handler(Looper.getMainLooper()).post(() -> end(e));
        }
    }

    private void openSound(boolean useMic, boolean useInner) throws Exception {
        int size = 4 * Math.max(BLOCK * 4, AudioRecord.getMinBufferSize(RATE, AudioFormat.CHANNEL_IN_STEREO, AudioFormat.ENCODING_PCM_16BIT));
        try {
            if (useMic) {
                AudioFormat mono = new AudioFormat.Builder().setSampleRate(RATE).setEncoding(AudioFormat.ENCODING_PCM_16BIT).setChannelMask(AudioFormat.CHANNEL_IN_MONO).build();
                mic = new AudioRecord.Builder().setAudioSource(wish.optBoolean("clean", true) ? MediaRecorder.AudioSource.VOICE_RECOGNITION : MediaRecorder.AudioSource.MIC).setAudioFormat(mono).setBufferSizeInBytes(size).build();
            }
            if (useInner && Build.VERSION.SDK_INT >= 29) {
                AudioFormat stereo = new AudioFormat.Builder().setSampleRate(RATE).setEncoding(AudioFormat.ENCODING_PCM_16BIT).setChannelMask(AudioFormat.CHANNEL_IN_STEREO).build();
                AudioPlaybackCaptureConfiguration what = new AudioPlaybackCaptureConfiguration.Builder(projection)
                    .addMatchingUsage(AudioAttributes.USAGE_MEDIA).addMatchingUsage(AudioAttributes.USAGE_GAME).addMatchingUsage(AudioAttributes.USAGE_UNKNOWN).build();
                inner = new AudioRecord.Builder().setAudioFormat(stereo).setAudioPlaybackCaptureConfig(what).setBufferSizeInBytes(size).build();
            }
        } catch (SecurityException | UnsupportedOperationException | IllegalArgumentException e) {
            tell("note", "The sound could not be opened: " + e.getMessage());
        }
        if (mic != null && mic.getState() != AudioRecord.STATE_INITIALIZED) { mic.release(); mic = null; }
        if (inner != null && inner.getState() != AudioRecord.STATE_INITIALIZED) { inner.release(); inner = null; }
        if (mic == null && inner == null) return;
        MediaFormat f = MediaFormat.createAudioFormat(MediaFormat.MIMETYPE_AUDIO_AAC, RATE, 2);
        f.setInteger(MediaFormat.KEY_BIT_RATE, Math.max(96000, Math.min(320000, wish.optInt("kbps", 192) * 1000)));
        f.setInteger(MediaFormat.KEY_AAC_PROFILE, MediaCodecInfo.CodecProfileLevel.AACObjectLC);
        f.setInteger(MediaFormat.KEY_MAX_INPUT_SIZE, BLOCK * 4);
        audio = MediaCodec.createEncoderByType(MediaFormat.MIMETYPE_AUDIO_AAC);
        audio.configure(f, null, null, MediaCodec.CONFIGURE_FLAG_ENCODE);
        audio.start();
        hasAudio = true;
    }

    /** Mixes the microphone with the sound of the phone and encodes it. */
    private void hear() {
        AudioRecord lead = mic != null ? mic : inner, other = mic != null ? inner : null;
        boolean leadMono = mic != null;
        short[] a = new short[BLOCK * (leadMono ? 1 : 2)], b = new short[BLOCK * 2];
        float voice = (float) Math.pow(10, wish.optDouble("micGain", 0) / 20), rest = (float) Math.pow(10, wish.optDouble("innerGain", 0) / 20), turn = 1;
        ByteBuffer out = ByteBuffer.allocateDirect(BLOCK * 4).order(java.nio.ByteOrder.nativeOrder());
        MediaCodec.BufferInfo info = new MediaCodec.BufferInfo();
        AudioTimestamp stamp = new AudioTimestamp();
        long count = 0, base = Long.MIN_VALUE, at = 0;
        try {
            if (other != null) other.startRecording();
            lead.startRecording();
            // Sound arrives a little after it was heard, so the last bit is still fetched after the stop.
            while (!stopping || (at < stopAt && now() < stopAt + 1000000)) {
                int got = 0;
                while (got < a.length) {
                    int n = lead.read(a, got, a.length - got);
                    if (n <= 0) throw new IllegalStateException("The sound stopped (" + n + ")");
                    got += n;
                }
                int more = other == null ? 0 : Math.max(0, other.read(b, 0, b.length, AudioRecord.READ_NON_BLOCKING));
                count += BLOCK;
                // When the first sample of this block was heard, on the same clock as the pictures.
                long heard = lead.getTimestamp(stamp, AudioTimestamp.TIMEBASE_MONOTONIC) == AudioRecord.SUCCESS
                    ? stamp.nanoTime / 1000 + (count - BLOCK - stamp.framePosition) * 1000000L / RATE : now() - BLOCK * 1000000L / RATE;
                long even = base + (count - BLOCK) * 1000000L / RATE;
                // Small wobbles are measuring errors, a large difference is real.
                if (base == Long.MIN_VALUE || Math.abs(heard - even) > 60000) base = heard - (count - BLOCK) * 1000000L / RATE;
                at = base + (count - BLOCK) * 1000000L / RATE;
                out.clear();
                float peak = 0;
                float[] mix = new float[BLOCK * 2];
                for (int i = 0; i < mix.length; i++) {
                    float v = leadMono ? a[i / 2] * voice : a[i] * rest;
                    if (i < more) v += b[i] * rest;
                    mix[i] = v;
                    peak = Math.max(peak, Math.abs(v));
                }
                // Never over the top: down at once, up slowly.
                float to = peak * 1.0f > 31000 ? 31000 / peak : 1, from = turn;
                turn = to < turn ? to : Math.min(1, Math.min(to, turn + 0.02f));
                for (int i = 0; i < mix.length; i++) {
                    float g = to < from ? Math.min(from + (turn - from) * Math.min(1, i / 128f), 31900 / Math.max(1, Math.abs(mix[i]))) : from + (turn - from) * i / mix.length;
                    out.putShort((short) Math.max(-32767, Math.min(32767, mix[i] * g)));
                }
                out.flip();
                long time;
                // Before the first picture there is nothing the sound could belong to.
                synchronized (lock) { time = place(at); }
                boolean on = time >= 0;
                // The encoder has to describe itself before the file can begin, so it hears silence first.
                if (on || !started) {
                    int in = audio.dequeueInputBuffer(20000);
                    if (in >= 0) {
                        ByteBuffer to2 = audio.getInputBuffer(in);
                        to2.clear();
                        if (on) to2.put(out); else to2.put(new byte[BLOCK * 4]);
                        audio.queueInputBuffer(in, 0, BLOCK * 4, on ? time : -1, 0);
                    }
                }
                drain(info);
            }
            Thread.sleep(40);
            drain(info);
        } catch (InterruptedException ignored) {
        } catch (IllegalStateException e) {
            if (!stopping) tell("note", "The sound ended: " + e.getMessage());
        } finally {
            try { lead.stop(); if (other != null) other.stop(); } catch (IllegalStateException ignored) { }
        }
    }
    private void drain(MediaCodec.BufferInfo info) {
        for (int i; (i = audio.dequeueOutputBuffer(info, 0)) != MediaCodec.INFO_TRY_AGAIN_LATER; ) {
            if (i == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) {
                synchronized (lock) { audioFormat = audio.getOutputFormat(); startFile(); }
                continue;
            }
            if (i < 0) continue;
            synchronized (lock) {
                boolean config = (info.flags & MediaCodec.BUFFER_FLAG_CODEC_CONFIG) != 0;
                if (started && !ended && !config && info.size > 0 && info.presentationTimeUs >= 0 && origin >= 0) {
                    info.presentationTimeUs = lastAudio = Math.max(info.presentationTimeUs, lastAudio + 1);
                    muxer.writeSampleData(audioTrack, audio.getOutputBuffer(i), info);
                }
            }
            audio.releaseOutputBuffer(i, false);
        }
    }

    void pause() {
        synchronized (lock) {
            if (ended || origin < 0) return;
            if (!paused) {
                paused = true;
                pausedAt = now();
            } else {
                breaks.add(new long[]{pausedAt, now()});
                paused = false;
                key();
            }
        }
        ((NotificationManager) getSystemService(NOTIFICATION_SERVICE)).notify(NOTE, note());
        tell(paused ? "paused" : "going", null);
    }
    void mark() {
        synchronized (lock) {
            long at = place(now());
            if (at < 0) return;
            marks.add(at / 1000);
        }
        tell("marked", null);
    }
    /** In milliseconds. A still screen sends no pictures, so the clock counts. */
    long length() {
        synchronized (lock) { return Math.max(0, ended ? finish : Math.max(lastVideo, place(paused ? pausedAt - 1 : now()))) / 1000; }
    }

    private void fail(Exception e) { end(e); }
    /** Closes the file. Safe to call more than once. */
    void end(Exception why) {
        if (stopping) return;
        long asked = now();
        synchronized (lock) { stopAt = asked; }
        stopping = true;
        try { if (sound != null) sound.join(1500); } catch (InterruptedException ignored) { }
        boolean good;
        // Pictures from before the stop may still be on their way through the encoder.
        try { if (video != null && started) video.signalEndOfInputStream(); } catch (IllegalStateException e) { allSeen = true; }
        synchronized (lock) {
            try { for (long left; started && !allSeen && (left = asked + 2000000 - now()) > 0; ) lock.wait(left / 1000 + 1); } catch (InterruptedException ignored) { }
            finish = Math.max(Math.max(lastVideo, lastAudio), place(paused ? pausedAt - 1 : asked));
            ended = true;
            good = started && lastVideo >= 0;
            // The last picture stays until the end, also when nothing moved for a long time.
            if (good && finish > lastVideo) {
                MediaCodec.BufferInfo last = new MediaCodec.BufferInfo();
                last.set(0, 0, finish, MediaCodec.BUFFER_FLAG_END_OF_STREAM);
                try { muxer.writeSampleData(videoTrack, ByteBuffer.allocateDirect(0), last); } catch (RuntimeException ignored) { }
            }
            try { if (muxer != null) { if (started) muxer.stop(); muxer.release(); } }
            catch (IllegalStateException e) { good = false; if (why == null) why = e; }
        }
        if (display != null) display.release();
        for (MediaCodec c : new MediaCodec[]{video, audio}) if (c != null) { try { c.stop(); } catch (IllegalStateException ignored) { } c.release(); }
        for (AudioRecord r : new AudioRecord[]{mic, inner}) if (r != null) r.release();
        if (projection != null) projection.stop();
        if (thread != null) thread.quitSafely();
        if (good) about(); else if (file != null) file.delete();
        running = null;
        tell(good ? "stopped" : "failed", good ? null : why == null ? "Nothing was recorded." : String.valueOf(why.getMessage()));
        stopForeground(true);
        stopSelf();
    }
    /** Kept beside the video, so the editor finds the recording even when it was closed meanwhile. */
    private void about() {
        try (java.io.FileWriter w = new java.io.FileWriter(new File(file.getPath() + ".json"))) {
            JSONObject o = new JSONObject().put("file", file.getName()).put("at", Long.parseLong(file.getName().replace(".mp4", "")))
                .put("ms", length()).put("width", width).put("height", height).put("size", file.length()).put("sound", hasAudio).put("marks", new org.json.JSONArray(marks));
            w.write(o.toString());
        } catch (java.io.IOException | JSONException ignored) { }
    }
    private void tell(String what, String text) {
        Listener l = listener;
        if (l == null) return;
        try {
            l.heard(new JSONObject().put("t", what).put("ms", length()).put("text", text == null ? "" : text));
        } catch (JSONException ignored) { }
    }

    private PendingIntent send(String what, int n) {
        return PendingIntent.getService(this, n, new Intent(this, RecorderService.class).setAction(what), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }
    private Notification note() {
        NotificationManager m = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        m.createNotificationChannel(new NotificationChannel("recorder", "Screen recording", NotificationManager.IMPORTANCE_LOW));
        PendingIntent open = PendingIntent.getActivity(this, 9, new Intent(this, EditorActivity.class).setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP), PendingIntent.FLAG_IMMUTABLE);
        return new Notification.Builder(this, "recorder").setSmallIcon(getApplicationInfo().icon).setOngoing(true).setContentIntent(open)
            .setContentTitle(paused ? "monoCut: paused" : "monoCut is recording the screen").setCategory(Notification.CATEGORY_SERVICE)
            .addAction(new Notification.Action.Builder(null, "Stop", send(STOP, 1)).build())
            .addAction(new Notification.Action.Builder(null, paused ? "Go on" : "Pause", send(PAUSE, 2)).build())
            .addAction(new Notification.Action.Builder(null, "Marker", send(MARK, 3)).build()).build();
    }
    @Override public void onDestroy() {
        if (running == this) end(null);
        super.onDestroy();
    }
}
