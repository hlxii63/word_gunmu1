/* 示例关卡（只在首页/编辑器中用于初始化本地关卡库；试玩页不会加载本文件） */
/* eslint-disable */
(function(root){
  root.WGDemo = {
  levels: [
    {
      "puzzle": {
        "format": "word-gunmu",
        "version": 1,
        "id": "demo-neighbor",
        "name": "初见 · 邻接",
        "difficulty": 1,
        "width": 5,
        "height": 5,
        "wrap": false,
        "condition": {
          "basis": "n",
          "intervals": [
            {
              "kind": "interval",
              "a": 1,
              "b": 1,
              "openA": false,
              "openB": false
            }
          ],
          "intervalOp": "and",
          "extras": [],
          "extraOp": "and",
          "combine": "and"
        },
        "letters": [
          "S",
          "K",
          "C",
          "A",
          "T",
          "U",
          "R",
          "D",
          "L",
          "M",
          "N",
          "P",
          "E",
          "N",
          "O",
          "B",
          "E",
          "E",
          "L",
          "W",
          "F",
          "E",
          "E",
          "L",
          "L"
        ],
        "words": [
          {
            "id": "w1",
            "text": "SUN",
            "category": "自然",
            "repeat": 1
          },
          {
            "id": "w2",
            "text": "CAT",
            "category": "动物",
            "repeat": 1
          },
          {
            "id": "w3",
            "text": "PEN",
            "category": "文具",
            "repeat": 1
          },
          {
            "id": "w4",
            "text": "OWL",
            "category": "动物",
            "repeat": 1
          },
          {
            "id": "w5",
            "text": "EEL",
            "category": "动物",
            "repeat": 2
          }
        ],
        "meta": {
          "createdAt": "2026-12-01T12:00:00.000Z",
          "updatedAt": "2026-12-01T12:00:00.000Z"
        }
      },
      "answer": {
        "format": "word-gunmu-answer",
        "version": 1,
        "puzzleId": "demo-neighbor",
        "solutions": {
          "w1": [
            [
              [
                0,
                0
              ],
              [
                0,
                1
              ],
              [
                0,
                2
              ]
            ]
          ],
          "w2": [
            [
              [
                2,
                0
              ],
              [
                3,
                0
              ],
              [
                4,
                0
              ]
            ]
          ],
          "w3": [
            [
              [
                1,
                2
              ],
              [
                2,
                2
              ],
              [
                3,
                2
              ]
            ]
          ],
          "w4": [
            [
              [
                4,
                2
              ],
              [
                4,
                3
              ],
              [
                4,
                4
              ]
            ]
          ],
          "w5": [
            [
              [
                1,
                3
              ],
              [
                2,
                3
              ],
              [
                3,
                3
              ]
            ],
            [
              [
                1,
                4
              ],
              [
                2,
                4
              ],
              [
                3,
                4
              ]
            ]
          ]
        },
        "check": "dx*dx + dy*dy == 1",
        "updatedAt": "2026-12-01T12:00:00.000Z"
      }
    },
    {
      "puzzle": {
        "format": "word-gunmu",
        "version": 1,
        "id": "demo-wrap",
        "name": "越界 · 骑士",
        "difficulty": 5,
        "width": 6,
        "height": 6,
        "wrap": true,
        "condition": {
          "basis": "n2",
          "intervals": [
            {
              "kind": "interval",
              "a": 5,
              "b": 5,
              "openA": false,
              "openB": false
            }
          ],
          "intervalOp": "and",
          "extras": [],
          "extraOp": "and",
          "combine": "and"
        },
        "letters": [
          "E",
          "A",
          "H",
          "C",
          "K",
          "G",
          "N",
          "R",
          "N",
          "M",
          "T",
          "O",
          "F",
          "R",
          "O",
          "H",
          "O",
          "C",
          "O",
          "C",
          "E",
          "I",
          "O",
          "R",
          "M",
          "D",
          "F",
          "I",
          "N",
          "E",
          "D",
          "N",
          "B",
          "W",
          "O",
          "O"
        ],
        "words": [
          {
            "id": "w1",
            "text": "MOON",
            "category": "自然",
            "repeat": 1
          },
          {
            "id": "w2",
            "text": "ECHO",
            "category": "声音",
            "repeat": 1
          },
          {
            "id": "w3",
            "text": "CODE",
            "category": "科技",
            "repeat": 1
          },
          {
            "id": "w4",
            "text": "RING",
            "category": "物件",
            "repeat": 1
          },
          {
            "id": "w5",
            "text": "ORBIT",
            "category": "天文",
            "repeat": 1
          }
        ],
        "meta": {
          "createdAt": "2026-12-01T12:00:00.000Z",
          "updatedAt": "2026-12-01T12:00:00.000Z"
        }
      },
      "answer": {
        "format": "word-gunmu-answer",
        "version": 1,
        "puzzleId": "demo-wrap",
        "solutions": {
          "w1": [
            [
              [
                3,
                1
              ],
              [
                4,
                3
              ],
              [
                5,
                5
              ],
              [
                0,
                1
              ]
            ]
          ],
          "w2": [
            [
              [
                5,
                4
              ],
              [
                1,
                3
              ],
              [
                3,
                2
              ],
              [
                5,
                1
              ]
            ]
          ],
          "w3": [
            [
              [
                3,
                0
              ],
              [
                2,
                2
              ],
              [
                1,
                4
              ],
              [
                0,
                0
              ]
            ]
          ],
          "w4": [
            [
              [
                5,
                3
              ],
              [
                3,
                4
              ],
              [
                1,
                5
              ],
              [
                5,
                0
              ]
            ]
          ],
          "w5": [
            [
              [
                0,
                3
              ],
              [
                1,
                1
              ],
              [
                2,
                5
              ],
              [
                3,
                3
              ],
              [
                4,
                1
              ]
            ]
          ]
        },
        "check": "dx*dx + dy*dy == 5",
        "updatedAt": "2026-12-01T12:00:00.000Z"
      }
    }
  ]
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
