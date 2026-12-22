"use client";

import { Map as MlMap, Marker, NavigationControl } from "maplibre-gl";
import { useEffect, useRef } from "react";
import { buildSatelliteStyle } from "@/lib/maps/satellite-style";
import { configureMapLibreWorker } from "@/lib/maps/worker";
import type { LngLat } from "@/types/domain";

const DEFAULT_ZOOM = 16;

function placePinEl(): HTMLDivElement {
  const el = document.createElement("div");
  el.style.width = "18px";
  el.style.height = "18px";
  el.style.borderRadius = "9999px";
  el.style.border = "2px solid #FFFDF8";
  el.style.background = "#2F4A3C";
  el.style.boxShadow = "0 1px 4px rgb(0 0 0 / 0.35)";
  el.title = "Place";
  return el;
}

/** Orange camera pin with a wedge pointing the way the street view is facing. */
function cameraPinEl(): HTMLDivElement {
  const wrap = document.createElement("div");
  wrap.style.position = "relative";
  wrap.style.width = "36px";
  wrap.style.height = "36px";
  wrap.title = "You are here — wedge shows which way you are looking";

  const rotor = document.createElement("div");
  rotor.dataset.role = "heading";
  rotor.style.position = "absolute";
  rotor.style.inset = "0";
  rotor.style.transform = "rotate(0deg)";
  rotor.style.transformOrigin = "50% 50%";

  const wedge = document.createElement("div");
  wedge.style.position = "absolute";
  wedge.style.left = "50%";
  wedge.style.top = "2px";
  wedge.style.width = "0";
  wedge.style.height = "0";
  wedge.style.marginLeft = "-8px";
  wedge.style.borderLeft = "8px solid transparent";
  wedge.style.borderRight = "8px solid transparent";
  wedge.style.borderBottom = "16px solid rgb(196 92 38 / 0.95)";
  wedge.style.filter = "drop-shadow(0 1px 1px rgb(0 0 0 / 0.35))";

  const dot = document.createElement("div");
  dot.style.position = "absolute";
  dot.style.left = "50%";
  dot.style.top = "50%";
  dot.style.width = "14px";
  dot.style.height = "14px";
  dot.style.margin = "-7px 0 0 -7px";
  dot.style.borderRadius = "9999px";
  dot.style.border = "2px solid #FFFDF8";
  dot.style.background = "#C45C26";
  dot.style.boxShadow = "0 1px 4px rgb(0 0 0 / 0.35)";
  dot.style.zIndex = "1";

  rotor.append(wedge);
  wrap.append(rotor, dot);
  return wrap;
}

function setHeading(el: HTMLDivElement, heading: number) {
  const rotor = el.querySelector<HTMLElement>("[data-role=heading]");
  if (rotor) rotor.style.transform = `rotate(${heading}deg)`;
}

/** Satellite mini-map with road/place labels: click to jump; orange pin + wedge follow street-view pose. */
export function VirtualVisitMap({
  place,
  camera,
  heading = 0,
  onRequestLook,
  className,
}: {
  place: LngLat;
  camera: LngLat;
  heading?: number;
  onRequestLook: (c: LngLat) => void;
  className?: string;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MlMap | null>(null);
  const placeMarker = useRef<Marker | null>(null);
  const cameraMarker = useRef<Marker | null>(null);
  const cameraEl = useRef<HTMLDivElement | null>(null);
  const onRequestRef = useRef(onRequestLook);
  useEffect(() => {
    onRequestRef.current = onRequestLook;
  }, [onRequestLook]);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    configureMapLibreWorker();
    const map = new MlMap({
      container: containerRef.current,
      style: buildSatelliteStyle(),
      center: [place.lng, place.lat],
      zoom: DEFAULT_ZOOM,
      attributionControl: { compact: true },
      dragRotate: false,
      pitchWithRotate: false,
    });
    map.addControl(new NavigationControl({ showCompass: false }), "top-right");
    placeMarker.current = new Marker({ element: placePinEl(), anchor: "center" }).setLngLat([place.lng, place.lat]).addTo(map);
    const cam = cameraPinEl();
    cameraEl.current = cam;
    setHeading(cam, heading);
    cameraMarker.current = new Marker({ element: cam, anchor: "center" }).setLngLat([camera.lng, camera.lat]).addTo(map);
    map.on("click", (e) => {
      onRequestRef.current({ lat: e.lngLat.lat, lng: e.lngLat.lng });
    });
    map.getCanvas().style.cursor = "crosshair";
    mapRef.current = map;
    return () => {
      placeMarker.current?.remove();
      cameraMarker.current?.remove();
      placeMarker.current = null;
      cameraMarker.current = null;
      cameraEl.current = null;
      map.remove();
      mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- create once per mount
  }, []);

  useEffect(() => {
    placeMarker.current?.setLngLat([place.lng, place.lat]);
  }, [place.lat, place.lng]);

  useEffect(() => {
    cameraMarker.current?.setLngLat([camera.lng, camera.lat]);
    mapRef.current?.easeTo({ center: [camera.lng, camera.lat], duration: 350 });
  }, [camera.lat, camera.lng]);

  useEffect(() => {
    if (cameraEl.current) setHeading(cameraEl.current, heading);
  }, [heading]);

  return (
    <div
      ref={containerRef}
      className={className}
      role="region"
      aria-label="Map around this place. Click to jump; the orange pin shows where you are and which way you face."
    />
  );
}
