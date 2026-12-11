// Made by tools/tripo/face_pick.py from the Tripo models in their rest pose: where each face kit sits,
// in the head bone's own space (model units; the Puppet scales the whole model).
export interface FaceData { eyes: [number, number, number][]; eyeR: number; mouth: [number, number, number]; mouthW: number; skin: string; fwd: [number, number, number]; up: [number, number, number] }
export const FACES: Record<string, FaceData> = {
 "ravi": {
  "eyes": [
   [
    0.0546,
    0.0771,
    0.0239
   ],
   [
    0.052,
    0.0771,
    -0.0279
   ]
  ],
  "eyeR": 0.0168,
  "mouth": [
   0.0726,
   0.0282,
   -0.0029
  ],
  "mouthW": 0.0518,
  "skin": "#b56b39",
  "fwd": [
   0.9975,
   0.0499,
   -0.0499
  ],
  "up": [
   -0.0499,
   0.9988,
   0.0025
  ]
 },
 "tilly": {
  "eyes": [
   [
    0.0568,
    0.0896,
    0.0225
   ],
   [
    0.0471,
    0.0899,
    -0.0462
   ]
  ],
  "eyeR": 0.0189,
  "mouth": [
   0.0797,
   0.0417,
   -0.0133
  ],
  "mouthW": 0.0546,
  "skin": "#e36d3a",
  "fwd": [
   0.973,
   0.1644,
   -0.1622
  ],
  "up": [
   -0.1622,
   0.9864,
   0.027
  ]
 },
 "nana": {
  "eyes": [
   [
    0.0899,
    0.1206,
    0.0379
   ],
   [
    0.0815,
    0.1204,
    -0.0484
   ]
  ],
  "eyeR": 0.0238,
  "mouth": [
   0.1158,
   0.0562,
   -0.0125
  ],
  "mouthW": 0.0714,
  "skin": "#ec8037",
  "fwd": [
   0.9949,
   0.0712,
   -0.0711
  ],
  "up": [
   -0.0711,
   0.9975,
   0.0051
  ]
 },
 "fielder": {
  "eyes": [
   [
    0.0509,
    0.093,
    0.0239
   ],
   [
    0.0415,
    0.093,
    -0.0354
   ]
  ],
  "eyeR": 0.0164,
  "mouth": [
   0.066,
   0.0443,
   -0.006
  ],
  "mouthW": 0.0478,
  "skin": "#db7534",
  "fwd": [
   0.9769,
   0.1521,
   -0.1503
  ],
  "up": [
   -0.1503,
   0.9884,
   0.0231
  ]
 },
 "keeper": {
  "eyes": [
   [
    0.0644,
    0.0718,
    0.0202
   ],
   [
    0.057,
    0.0716,
    -0.0336
   ]
  ],
  "eyeR": 0.0158,
  "mouth": [
   0.079,
   0.0111,
   -0.0049
  ],
  "mouthW": 0.0528,
  "skin": "#cb7436",
  "fwd": [
   0.9979,
   0.0454,
   -0.0454
  ],
  "up": [
   -0.0454,
   0.999,
   0.0021
  ]
 },
 "umpire": {
  "eyes": [
   [
    0.0524,
    0.0893,
    0.0232
   ],
   [
    0.0478,
    0.0892,
    -0.0268
   ]
  ],
  "eyeR": 0.0145,
  "mouth": [
   0.0754,
   0.0425,
   -0.0027
  ],
  "mouthW": 0.0462,
  "skin": "#d86b25",
  "fwd": [
   0.9961,
   0.0624,
   -0.0623
  ],
  "up": [
   -0.0623,
   0.9981,
   0.0039
  ]
 }
} as Record<string, FaceData>;
