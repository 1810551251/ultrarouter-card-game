(function (root) {
  'use strict';
  root.FrostCardDesigns ||= {};
  root.FrostCardDesigns.xs039 = {
    "recipes": {
      "normal": {
        "style": "room",
        "colors": [
          "#8edbd0",
          "#e7dfc8"
        ],
        "label": "解弦川·普攻",
        "subtitle": "一榫牵弦",
        "layers": [
          {
            "phase": "charge",
            "shape": "ring",
            "anchor": "caster",
            "color": "#e7dfc8",
            "radius": 0.18,
            "life": 0.2,
            "delay": 0,
            "offsetX": 0,
            "offsetY": -0.55,
            "angle": 0,
            "squash": 0.55,
            "x": 0.5,
            "y": 0.5,
            "branches": 3
          },
          {
            "phase": "hit",
            "shape": "flare",
            "anchor": "targets",
            "color": "#e7dfc8",
            "radius": 0.23,
            "life": 0.16,
            "delay": 0,
            "offsetX": 0,
            "offsetY": 0,
            "angle": 0,
            "squash": 1,
            "x": 0.5,
            "y": 0.5,
            "branches": 3
          },
          {
            "phase": "hit",
            "shape": "ring",
            "anchor": "targets",
            "color": "#8edbd0",
            "radius": 0.32,
            "life": 0.25,
            "delay": 35,
            "offsetX": 0,
            "offsetY": 0,
            "angle": 0,
            "squash": 0.55,
            "x": 0.5,
            "y": 0.5,
            "branches": 3
          }
        ],
        "tuning": {
          "chargeMs": 180,
          "travelMs": 240,
          "recoveryMs": 260,
          "scale": 1,
          "particleScale": 0.35,
          "lunge": 0.18,
          "shake": 0.16,
          "flash": 0.2,
          "cutin": false
        }
      },
      "skill": {
        "style": "room",
        "colors": [
          "#8edbd0",
          "#e7dfc8"
        ],
        "label": "对榫换位",
        "subtitle": "绳影先行 · 一榫定点",
        "layers": [
          {
            "phase": "charge",
            "shape": "ring",
            "anchor": "caster",
            "color": "#e7dfc8",
            "radius": 0.26,
            "life": 0.36,
            "delay": 0,
            "offsetX": 0,
            "offsetY": -0.55,
            "angle": 0,
            "squash": 0.5,
            "x": 0.5,
            "y": 0.5,
            "branches": 3
          },
          {
            "phase": "release",
            "shape": "ring",
            "anchor": "targets",
            "color": "#8edbd0",
            "radius": 0.38,
            "life": 0.5,
            "delay": 0,
            "offsetX": 0,
            "offsetY": 0.28,
            "angle": 0,
            "squash": 0.3,
            "x": 0.5,
            "y": 0.5,
            "branches": 3
          },
          {
            "phase": "hit",
            "shape": "flare",
            "anchor": "targets",
            "color": "#e7dfc8",
            "radius": 0.25,
            "life": 0.18,
            "delay": 0,
            "offsetX": 0,
            "offsetY": 0,
            "angle": 0,
            "squash": 1,
            "x": 0.5,
            "y": 0.5,
            "branches": 3
          },
          {
            "phase": "hit",
            "shape": "ring",
            "anchor": "targets",
            "color": "#8edbd0",
            "radius": 0.47,
            "life": 0.5,
            "delay": 80,
            "offsetX": 0,
            "offsetY": 0,
            "angle": 0,
            "squash": 0.62,
            "x": 0.5,
            "y": 0.5,
            "branches": 3
          },
          {
            "phase": "recover",
            "shape": "ring",
            "anchor": "targets",
            "color": "#567f77",
            "radius": 0.3,
            "life": 0.42,
            "delay": 0,
            "offsetX": 0,
            "offsetY": 0,
            "angle": 0,
            "squash": 0.42,
            "x": 0.5,
            "y": 0.5,
            "branches": 3
          }
        ],
        "tuning": {
          "chargeMs": 540,
          "travelMs": 680,
          "recoveryMs": 700,
          "scale": 1,
          "particleScale": 0.85,
          "lunge": 0.25,
          "shake": 0.35,
          "flash": 0.42,
          "cutin": false
        }
      },
      "xs039-skill-2": {
        "style": "room",
        "colors": [
          "#8edbd0",
          "#e7dfc8"
        ],
        "label": "空壳留震·三榫共鸣",
        "subtitle": "三点亮榫 · 一列同鸣",
        "layers": [
          {
            "phase": "charge",
            "shape": "ring",
            "anchor": "caster",
            "color": "#e7dfc8",
            "radius": 0.23,
            "life": 0.3,
            "delay": 0,
            "offsetX": -0.24,
            "offsetY": -0.56,
            "angle": 0,
            "squash": 1,
            "x": 0.5,
            "y": 0.5,
            "branches": 3
          },
          {
            "phase": "charge",
            "shape": "ring",
            "anchor": "caster",
            "color": "#e7dfc8",
            "radius": 0.23,
            "life": 0.3,
            "delay": 170,
            "offsetX": 0.24,
            "offsetY": -0.56,
            "angle": 0,
            "squash": 1,
            "x": 0.5,
            "y": 0.5,
            "branches": 3
          },
          {
            "phase": "charge",
            "shape": "ring",
            "anchor": "caster",
            "color": "#e7dfc8",
            "radius": 0.23,
            "life": 0.34,
            "delay": 340,
            "offsetX": 0,
            "offsetY": -0.78,
            "angle": 0,
            "squash": 1,
            "x": 0.5,
            "y": 0.5,
            "branches": 3
          },
          {
            "phase": "release",
            "shape": "scan",
            "anchor": "targets",
            "color": "#8edbd0",
            "radius": 0.42,
            "life": 0.36,
            "delay": 0,
            "offsetX": 0,
            "offsetY": 0,
            "angle": 0,
            "squash": 0.56,
            "x": 0.5,
            "y": 0.5,
            "branches": 3
          },
          {
            "phase": "hit",
            "shape": "flare",
            "anchor": "targets",
            "color": "#e7dfc8",
            "radius": 0.32,
            "life": 0.17,
            "delay": 0,
            "offsetX": 0,
            "offsetY": 0,
            "angle": 0,
            "squash": 1,
            "x": 0.5,
            "y": 0.5,
            "branches": 3
          },
          {
            "phase": "hit",
            "shape": "wave",
            "anchor": "targets",
            "color": "#8edbd0",
            "radius": 0.56,
            "life": 0.48,
            "delay": 40,
            "offsetX": 0,
            "offsetY": 0,
            "angle": 0,
            "squash": 0.62,
            "x": 0.5,
            "y": 0.5,
            "branches": 3
          },
          {
            "phase": "recover",
            "shape": "ring",
            "anchor": "targets",
            "color": "#567f77",
            "radius": 0.4,
            "life": 0.5,
            "delay": 0,
            "offsetX": 0,
            "offsetY": 0,
            "angle": 0,
            "squash": 0.45,
            "x": 0.5,
            "y": 0.5,
            "branches": 3
          }
        ],
        "tuning": {
          "chargeMs": 920,
          "travelMs": 720,
          "recoveryMs": 1050,
          "scale": 1.12,
          "particleScale": 1.05,
          "lunge": 0.12,
          "shake": 0.65,
          "flash": 0.58,
          "cutin": true
        }
      }
    },
    "assets": {
      "skill": {
        "cast": {
          "delivered": {
            "width": 1254,
            "height": 1254,
            "contentBox": [
              247,
              231,
              766,
              867
            ]
          },
          "blend": "normal"
        },
        "impact": {
          "delivered": {
            "width": 1254,
            "height": 1254,
            "contentBox": [
              298,
              288,
              659,
              661
            ]
          },
          "blend": "normal"
        }
      },
      "xs039-skill-2": {
        "cast": {
          "delivered": {
            "width": 1254,
            "height": 1254,
            "contentBox": [
              146,
              97,
              985,
              900
            ]
          },
          "blend": "normal"
        },
        "impact": {
          "delivered": {
            "width": 1254,
            "height": 1254,
            "contentBox": [
              130,
              159,
              997,
              952
            ]
          },
          "blend": "normal"
        }
      }
    }
  };
})(globalThis);
