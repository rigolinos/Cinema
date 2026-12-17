# Decupagem do diálogo Ana e Bruno (Gemini)

```
3 planos (o especialista faria 2 ou 3: Ana, Bruno e talvez o detalhe do celular)

1. [close · altura_olhos · bloco 1] Ana, do peito para cima. Capte: 'Tu pegou meu celular?'.
2. [medio · altura_olhos · bloco 2] Bruno, da cintura para cima, mexendo na panela. Capte: 'Nem vi teu celular hoje.'; a reação dele; e Ana entrando em quadro perguntando 'Então por que ele tá no teu bolso?' e apontando para o bolso dele.
3. [detalhe · de_cima · bloco 3] Detalhe do bolso de Bruno. Capte: Bruno olhando para o bolso em silêncio e o celular tocando lá dentro.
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
      "description": "Ana, do peito para cima. Capte: 'Tu pegou meu celular?'.",
      "location": "Cozinha",
      "wardrobe": "Roupa casual",
      "why": "Começar com um close prende a atenção logo no gancho.",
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
      "description": "Bruno, da cintura para cima, mexendo na panela. Capte: 'Nem vi teu celular hoje.'; a reação dele; e Ana entrando em quadro perguntando 'Então por que ele tá no teu bolso?' e apontando para o bolso dele.",
      "location": "Cozinha",
      "wardrobe": "Roupa casual",
      "why": "Mostrar a interação e o apontar para o bolso no plano médio.",
      "people": [
        "Bruno",
        "Ana"
      ]
    },
    {
      "block": 3,
      "framing": "detalhe",
      "angle": "de_cima",
      "movement": "parado",
      "orientation": "vertical",
      "description": "Detalhe do bolso de Bruno. Capte: Bruno olhando para o bolso em silêncio e o celular tocando lá dentro.",
      "location": "Cozinha",
      "wardrobe": "Roupa casual",
      "why": "O detalhe do celular tocando no bolso revela a piada da virada.",
      "people": [
        "Bruno"
      ]
    }
  ]
}
```
