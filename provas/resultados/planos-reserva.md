# Decupagem do diálogo Ana e Bruno (Groq)

```
6 planos (o especialista faria 2 ou 3: Ana, Bruno e talvez o detalhe do celular)

1. [close · altura_olhos · bloco 1] Ana entra na cozinha, de peito para cima, fala: "Tu pegou meu celular?"
2. [medio · altura_olhos · bloco 1] Bruno está mexendo a panela, reage ao ouvir Ana.
3. [close · altura_olhos · bloco 2] Ana aponta para o bolso de Bruno e fala: "Então por que ele tá no teu bolso?"
4. [medio · altura_olhos · bloco 2] Bruno olha para o bolso, fica em silêncio, mostrando tensão.
5. [detalhe · de_cima · bloco 3] Celular vibra dentro do bolso de Bruno.
6. [close · altura_olhos · bloco 3] Bruno olha surpreso para o celular que toca, reação final.
```

Resposta crua:

```json
{
  "shots": [
    {
      "block": 1,
      "framing": "close",
      "angle": "altura_olhos",
      "movement": "parado",
      "orientation": "vertical",
      "description": "Ana entra na cozinha, de peito para cima, fala: \"Tu pegou meu celular?\"",
      "location": "Cozinha",
      "wardrobe": "",
      "why": "Gancho visual para prender a atenção",
      "people": [
        "Ana"
      ]
    },
    {
      "block": 1,
      "framing": "medio",
      "angle": "altura_olhos",
      "movement": "parado",
      "orientation": "vertical",
      "description": "Bruno está mexendo a panela, reage ao ouvir Ana.",
      "location": "Cozinha",
      "wardrobe": "",
      "why": "Mostrar a reação de Bruno ao questionamento",
      "people": [
        "Bruno"
      ]
    },
    {
      "block": 2,
      "framing": "close",
      "angle": "altura_olhos",
      "movement": "parado",
      "orientation": "vertical",
      "description": "Ana aponta para o bolso de Bruno e fala: \"Então por que ele tá no teu bolso?\"",
      "location": "Cozinha",
      "wardrobe": "",
      "why": "Focar na acusação de Ana",
      "people": [
        "Ana"
      ]
    },
    {
      "block": 2,
      "framing": "medio",
      "angle": "altura_olhos",
      "movement": "parado",
      "orientation": "vertical",
      "description": "Bruno olha para o bolso, fica em silêncio, mostrando tensão.",
      "location": "Cozinha",
      "wardrobe": "",
      "why": "Mostrar a reação de dúvida de Bruno",
      "people": [
        "Bruno"
      ]
    },
    {
      "block": 3,
      "framing": "detalhe",
      "angle": "de_cima",
      "movement": "aproximando",
      "orientation": "vertical",
      "description": "Celular vibra dentro do bolso de Bruno.",
      "location": "Cozinha",
      "wardrobe": "",
      "why": "Detalhar o toque do celular que gera a virada",
      "people": []
    },
    {
      "block": 3,
      "framing": "close",
      "angle": "altura_olhos",
      "movement": "parado",
      "orientation": "vertical",
      "description": "Bruno olha surpreso para o celular que toca, reação final.",
      "location": "Cozinha",
      "wardrobe": "",
      "why": "Encerrar com a reação engraçada de Bruno",
      "people": [
        "Bruno"
      ]
    }
  ]
}
```
