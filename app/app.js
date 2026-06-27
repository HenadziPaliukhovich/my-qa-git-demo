const button = document.getElementById('checkBtn');
const result = document.getElementById('result');

button.addEventListener('click', () => {
  result.textContent = 'UI smoke check passed';
});
