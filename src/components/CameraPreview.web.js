import { createElement, useEffect, useState } from 'react';

export default function CameraPreview({ facing = 'user' }) {
  const [videoElement, setVideoElement] = useState(null);
  useEffect(() => {
    if (!videoElement) return undefined;
    let active = true;
    let stream = null;
    const stop = () => stream?.getTracks().forEach((track) => track.stop());
    navigator.mediaDevices?.getUserMedia({ audio: false, video: { facingMode: facing } })
      .then((value) => {
        stream = value;
        if (active) videoElement.srcObject = value;
        else stop();
      })
      .catch((error) => console.warn('Camera preview failed:', error?.message || error));
    return () => { active = false; stop(); videoElement.srcObject = null; };
  }, [facing, videoElement]);
  return createElement('video', {
    ref: setVideoElement, autoPlay: true, muted: true, playsInline: true,
    style: { width: '100%', height: '100%', objectFit: 'cover', transform: facing === 'user' ? 'scaleX(-1)' : 'none' },
  });
}
