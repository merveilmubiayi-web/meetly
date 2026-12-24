import React, { useEffect, useState } from 'react';
import { mediaDevices, RTCView } from '@livekit/react-native-webrtc';

export default function CameraPreview({ facing = 'user', style }) {
  const [url, setUrl] = useState(null);
  useEffect(() => {
    let active = true;
    let stream = null;
    const stop = () => stream?.getTracks().forEach((track) => track.stop());
    mediaDevices.getUserMedia({ audio: false, video: { facingMode: facing } })
      .then((value) => { stream = value; if (active) setUrl(value.toURL()); else stop(); })
      .catch((error) => console.warn('Camera preview failed:', error?.message || error));
    return () => { active = false; stop(); };
  }, [facing]);
  return url ? <RTCView streamURL={url} style={style} objectFit="cover" mirror={facing === 'user'} /> : null;
}