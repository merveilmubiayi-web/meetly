import { Platform } from 'react-native';
import { AudioModule, requestRecordingPermissionsAsync, setAudioModeAsync, RecordingPresets } from 'expo-audio';

class UniversalAudioRecorder {
  constructor() {
    this.recording = null;
    this.mediaRecorder = null;
    this.audioChunks = [];
    this.stream = null;
    this.startTime = 0;
  }

  async start() {
    this.startTime = Date.now();

    // ─── WEB PLATFORM ───
    if (Platform.OS === 'web') {
      if (!navigator?.mediaDevices?.getUserMedia) {
        throw new Error('L’enregistrement audio n’est pas supporté sur ce navigateur.');
      }
      this.stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      this.audioChunks = [];
      // AAC/MP4 d'abord : lisible sur iPhone, contrairement au WebM.
      const mimeType = ['audio/mp4;codecs=mp4a.40.2', 'audio/webm', 'audio/mp4']
        .find((type) => MediaRecorder.isTypeSupported(type));
      const options = mimeType ? { mimeType } : {};

      this.mediaRecorder = new MediaRecorder(this.stream, options);
      this.mediaRecorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) {
          this.audioChunks.push(event.data);
        }
      };
      this.mediaRecorder.start(100);
      return true;
    }

    // ─── NATIVE PLATFORM (iOS / Android) ───
    const { granted } = await requestRecordingPermissionsAsync();
    if (!granted) {
      throw new Error('L’accès au microphone est requis.');
    }

    await setAudioModeAsync({
      allowsRecording: true,
      playsInSilentMode: true,
      interruptionMode: 'doNotMix',
    });

    // AudioRecorder n'est qu'un type TypeScript : la classe native est sur AudioModule.
    const { ios, android, web, ...common } = RecordingPresets.HIGH_QUALITY;
    // Expo SDK 57 exposes AudioRecorder through AudioModule at runtime (verified against Expo's SDK 57 implementation).
    // eslint-disable-next-line import/namespace
    const recording = new AudioModule.AudioRecorder({ ...common, ...(Platform.OS === 'ios' ? ios : android) });
    try {
      await recording.prepareToRecordAsync();
      recording.record();
      this.recording = recording;
    } catch (error) {
      recording.release();
      await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => {});
      throw error;
    }
    return true;
  }

  async stop() {
    const duration = Math.max(1, (Date.now() - this.startTime) / 1000);

    // ─── WEB PLATFORM ───
    if (Platform.OS === 'web') {
      if (!this.mediaRecorder) return { uri: null, duration: 0 };

      return new Promise((resolve) => {
        this.mediaRecorder.onstop = () => {
          const mimeType = this.mediaRecorder.mimeType || 'audio/webm';
          const blob = new Blob(this.audioChunks, { type: mimeType });
          const uri = URL.createObjectURL(blob);
          if (this.stream) {
            this.stream.getTracks().forEach((track) => track.stop());
            this.stream = null;
          }
          this.mediaRecorder = null;
          this.audioChunks = [];
          resolve({ uri, duration, mimeType: mimeType.split(';')[0] });
        };
        this.mediaRecorder.stop();
      });
    }

    // ─── NATIVE PLATFORM (iOS / Android) ───
    if (!this.recording) return { uri: null, duration: 0 };
    const recording = this.recording;
    try {
      await recording.stop();
      return { uri: recording.uri, duration, mimeType: 'audio/mp4' };
    } finally {
      recording.release();
      this.recording = null;
      await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => {});
    }
  }

  async cancel() {
    if (Platform.OS === 'web') {
      if (this.mediaRecorder && this.mediaRecorder.state !== 'inactive') {
        try {
          this.mediaRecorder.stop();
        } catch {}
      }
      if (this.stream) {
        this.stream.getTracks().forEach((track) => track.stop());
        this.stream = null;
      }
      this.mediaRecorder = null;
      this.audioChunks = [];
      return;
    }

    if (this.recording) {
      const recording = this.recording;
      try {
        await recording.stop();
      } catch {
      } finally {
        recording.release();
        this.recording = null;
        await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => {});
      }
    }
  }
}

export const createAudioRecorder = () => new UniversalAudioRecorder();

