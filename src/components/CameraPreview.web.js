import React, { createElement, useEffect, useRef } from 'react';

export default function CameraPreview({ facing = 'user' }) {
  const ref = useRef(null);
  useEffect(() => {
    let active = true;
    let stream = null;
    const stop = () => stream?.getTracks().forEach((track) => track.stop());
    navigator.mediaDevices?.getUserMedia({ audio: false, video: { facingMode: facing } })
      .then((value) => { stream = value; if (active && ref.current) ref.current.srcObject = value; else stop(); })
      .catch((error) => console.warn('Camera preview failed:', error?.message || error));
    return () => { active = false; stop(); };
  }, [facing]);
  return createElement('video', {
    ref, autoPlay: true, muted: true, playsInline: true,
    style: { width: '100%', height: '100%', objectFit: 'cover', transform: facing === 'user' ? 'scaleX(-1)' : 'none' },
  });
}