FROM python:3.12-slim

WORKDIR /app
RUN pip install --no-cache-dir Flask==3.1.0 prometheus-client==0.21.1 psutil==6.1.1
COPY microservice_node.py .

CMD ["python", "microservice_node.py"]
